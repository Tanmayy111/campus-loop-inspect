const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const sessions = new Map();
const mime = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml" };

function cookies(req) {
  return Object.fromEntries((req.headers.cookie || "").split(";").filter(Boolean).map(x => {
    const i = x.indexOf("="); return [x.slice(0, i).trim(), decodeURIComponent(x.slice(i + 1))];
  }));
}
function session(req, res) {
  const id = cookies(req).campus_loop_session;
  if (id && sessions.has(id)) return sessions.get(id);
  const fresh = { id: crypto.randomBytes(18).toString("hex"), mcp: {}, oauth: null };
  sessions.set(fresh.id, fresh);
  res.setHeader("Set-Cookie", `campus_loop_session=${fresh.id}; HttpOnly; SameSite=Lax; Path=/`);
  return fresh;
}
function send(res, status, body, headers = {}) { res.writeHead(status, { "Cache-Control": "no-store", ...headers }); res.end(body); }
function json(res, status, data) { send(res, status, JSON.stringify(data), { "Content-Type": "application/json; charset=utf-8" }); }
function baseUrl(req) { return process.env.APP_URL || `http://${req.headers.host || `localhost:${PORT}`}`; }
function b64url(buf) { return Buffer.from(buf).toString("base64url"); }
function parseMcp(text) {
  try { return JSON.parse(text); } catch (_) {
    const match = text.match(/^data:\s*(.+)$/m);
    if (match) return JSON.parse(match[1]);
    throw new Error("Swiggy MCP returned an unreadable response.");
  }
}
async function exchangeToken(code, verifier, redirectUri) {
  const response = await fetch("https://mcp.swiggy.com/auth/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "authorization_code", code, code_verifier: verifier, redirect_uri: redirectUri })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error_description || data.error || "Swiggy sign-in could not be completed.");
  return { ...data, expiresAt: Date.now() + (data.expires_in || 0) * 1000 };
}
async function refreshToken(s) {
  if (!s.oauth?.refresh_token || Date.now() < (s.oauth.expiresAt - 60000)) return;
  const response = await fetch("https://mcp.swiggy.com/auth/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "refresh_token", refresh_token: s.oauth.refresh_token })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Your Swiggy session expired. Please connect again.");
  s.oauth = { ...s.oauth, ...data, expiresAt: Date.now() + (data.expires_in || 0) * 1000 };
}
async function mcpRequest(s, server, payload, sessionId) {
  await refreshToken(s);
  const response = await fetch(`https://mcp.swiggy.com/${server}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json", "Accept": "application/json, text/event-stream",
      "Authorization": `Bearer ${s.oauth.access_token}`,
      ...(sessionId ? { "Mcp-Session-Id": sessionId } : {})
    },
    body: JSON.stringify(payload)
  });
  const text = await response.text();
  const data = parseMcp(text);
  if (!response.ok || data.error) throw new Error(data.error?.message || `Swiggy MCP error (${response.status}).`);
  return { data, sessionId: response.headers.get("mcp-session-id") || sessionId };
}
async function mcpCall(s, server, tool, args) {
  if (!s.oauth?.access_token) throw new Error("Connect Swiggy MCP first.");
  let mcp = s.mcp[server];
  if (!mcp?.sessionId) {
    const init = await mcpRequest(s, server, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Campus Loop", version: "1.0.0" } } });
    mcp = { sessionId: init.sessionId }; s.mcp[server] = mcp;
    // Streamable HTTP servers often acknowledge JSON-RPC notifications with an empty 202 body.
    // The notification is useful but must not break a real search if its acknowledgement has no JSON.
    try { await mcpRequest(s, server, { jsonrpc: "2.0", method: "notifications/initialized", params: {} }, mcp.sessionId); } catch (_) { /* empty notification acknowledgement */ }
  }
  const result = await mcpRequest(s, server, { jsonrpc: "2.0", id: Date.now(), method: "tools/call", params: { name: tool, arguments: args } }, mcp.sessionId);
  return result.data.result?.structuredContent || result.data.result?.content || result.data.result;
}
function pickAddress(data) {
  const addresses = data?.addresses || data?.data?.addresses || [];
  const resolution = data?.resolution || data?.data?.resolution || {};
  return addresses.find(a => a.id === resolution.defaultAddressId) || addresses.find(a => a.addressCategory === "Home") || addresses[0];
}
function getRoute(url) { return new URL(url, "http://localhost"); }

const server = http.createServer(async (req, res) => {
  const url = getRoute(req.url);
  const s = session(req, res);
  try {
    if (url.pathname === "/api/swiggy/status") return json(res, 200, { connected: Boolean(s.oauth?.access_token), expiresAt: s.oauth?.expiresAt || null });
    if (url.pathname === "/auth/swiggy/start") {
      const redirectUri = `${baseUrl(req)}/auth/swiggy/callback`;
      const register = await fetch("https://mcp.swiggy.com/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client_name: "Campus Loop prototype", redirect_uris: [redirectUri], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }) });
      const client = await register.json().catch(() => ({}));
      if (!register.ok || !client.client_id) throw new Error(client.error_description || "Could not register this local prototype with Swiggy.");
      const verifier = b64url(crypto.randomBytes(32));
      const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
      const state = b64url(crypto.randomBytes(24));
      s.pendingAuth = { verifier, state, redirectUri };
      const auth = new URL("https://mcp.swiggy.com/auth/authorize");
      auth.searchParams.set("response_type", "code"); auth.searchParams.set("client_id", client.client_id); auth.searchParams.set("redirect_uri", redirectUri);
      auth.searchParams.set("code_challenge", challenge); auth.searchParams.set("code_challenge_method", "S256"); auth.searchParams.set("state", state); auth.searchParams.set("scope", "mcp:tools mcp:resources");
      return send(res, 302, "", { Location: auth.toString() });
    }
    if (url.pathname === "/auth/swiggy/callback") {
      if (url.searchParams.get("state") !== s.pendingAuth?.state) throw new Error("Sign-in verification failed. Please try again.");
      s.oauth = await exchangeToken(url.searchParams.get("code"), s.pendingAuth.verifier, s.pendingAuth.redirectUri);
      s.pendingAuth = null; s.mcp = {};
      return send(res, 302, "", { Location: "/?connected=1" });
    }
    if (url.pathname === "/api/swiggy/food" && req.method === "GET") {
      const addresses = await mcpCall(s, "food", "get_addresses", {});
      const address = pickAddress(addresses);
      if (!address) throw new Error("No saved Swiggy address found. Add an address in Swiggy, then reconnect.");
      const query = (url.searchParams.get("query") || "thali").slice(0, 60);
      const results = await mcpCall(s, "food", "search_restaurants", { addressId: address.id, query });
      return json(res, 200, { source: "Swiggy Food MCP", address: address.addressLine || address.name || "Saved address", results });
    }
    if (url.pathname === "/api/swiggy/dineout" && req.method === "GET") {
      const query = (url.searchParams.get("query") || "casual dining").slice(0, 60);
      const results = await mcpCall(s, "dineout", "search_restaurants_dineout", { latitude: 22.7196, longitude: 75.8577, query });
      return json(res, 200, { source: "Swiggy Dineout MCP", city: "Indore", results });
    }
    if (url.pathname === "/api/swiggy/tools" && req.method === "GET") {
      const serverName = url.searchParams.get("server") === "dineout" ? "dineout" : "food";
      const tools = await mcpCall(s, serverName, "__not_a_real_tool__", {});
      return json(res, 200, { tools });
    }
    const requested = url.pathname === "/" ? "/index.html" : url.pathname;
    const safe = path.normalize(requested).replace(/^([.][.][\\/])+/, "");
    const file = path.join(PUBLIC_DIR, safe);
    if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, "Not found");
    return send(res, 200, fs.readFileSync(file), { "Content-Type": mime[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
  } catch (error) {
    if (url.pathname.startsWith("/api/")) return json(res, 400, { error: error.message || "Something went wrong." });
    return send(res, 400, `<h1>Campus Loop</h1><p>${String(error.message || error)}</p><p><a href="/">Return to prototype</a></p>`, { "Content-Type": "text/html; charset=utf-8" });
  }
});
server.listen(PORT, () => console.log(`Campus Loop is running at http://localhost:${PORT}`));
