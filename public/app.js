const state = JSON.parse(localStorage.getItem("campusLoopState") || '{"used":0,"history":[]}');
const meals = [
  { lane: "Your usual", name: "Dal Tadka + 4 rotis", detail: "Warm, filling and familiar after class.", provider: "Kaki’s Home Kitchen", price: 89, image: "https://images.unsplash.com/photo-1547592180-85f173990554?auto=format&fit=crop&w=640&q=82", reason: "Rule: familiar vegetarian comfort food" },
  { lane: "Try something new", name: "Paneer Bhurji + jeera rice", detail: "A midweek variety pick, still within your budget.", provider: "Annapurna Tiffin Co.", price: 109, image: "https://images.unsplash.com/photo-1601050690597-df0568f70950?auto=format&fit=crop&w=640&q=82", reason: "Rule: different cuisine, same budget band" },
  { lane: "Light & budget", name: "Veg pulao + raita", detail: "A lighter option for a low-appetite day.", provider: "Meera’s Veg Kitchen", price: 69, image: "https://images.unsplash.com/photo-1589301760014-d929f3979dbc?auto=format&fit=crop&w=640&q=82", reason: "Rule: lower price and lighter meal" }
];
const $ = (selector) => document.querySelector(selector);

function save() { localStorage.setItem("campusLoopState", JSON.stringify(state)); }
function toast(message) { const t = $("#toast"); t.textContent = message; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 3200); }
function renderProgress() {
  const left = Math.max(0, 6 - state.used);
  $("#credits").textContent = left; $("#progressText").textContent = `${state.used} / 6 meals chosen`;
  $("#progressBar").style.width = `${(state.used / 6) * 100}%`;
  document.querySelectorAll(".week-dots i").forEach((dot, index) => dot.classList.toggle("used", index < state.used));
  if (state.used >= 5) { $("#sundayHeading").textContent = "Your Sunday perk is unlocked ✦"; $("#sundayCopy").textContent = "Pick one reward: Food savings, a Dineout deal, or an Instamart delivery benefit."; }
}
function renderPicks() {
  $("#picks").innerHTML = meals.map((meal, index) => `<article class="meal-card" data-index="${index}">
    <div class="meal-image"><img src="${meal.image}" alt="${meal.name}" /></div><div class="meal-detail"><span class="lane">${meal.lane}</span><h3>${meal.name}</h3><p>${meal.detail}</p><span class="provider-name"><span>●</span> Served by ${meal.provider}</span><div class="meal-footer"><b>₹${meal.price}</b><button class="choose">Add</button></div></div>
  </article>`).join("");
  document.querySelectorAll(".meal-card").forEach(card => card.addEventListener("click", () => chooseMeal(meals[Number(card.dataset.index)])));
}
function chooseMeal(meal) {
  if (state.used >= 6) return toast("Your demo pack is complete. Refresh the demo to start another week.");
  $("#checkout").classList.remove("hidden");
  $("#checkout").innerHTML = `<div class="confirmed">✓ TOMORROW'S PICK HELD · ${meal.reason}</div><h3>${meal.name}</h3><p class="checkout-provider">Served by ${meal.provider}</p>
    <div class="bill-row"><span>Meal price</span><span>₹${meal.price}</span></div><div class="bill-row"><span>Campus Loop credit</span><span>−₹${meal.price}</span></div><div class="bill-row"><span>Student savings visible at checkout</span><span>₹${meal.price}</span></div><div class="bill-row total"><span>Pay today</span><span>₹0</span></div>
    <button id="confirmMeal" class="outline-button" style="margin:10px 0 0">Confirm tomorrow's meal</button>`;
  $("#confirmMeal").addEventListener("click", () => {
    state.used++; state.history.push(meal.name); save(); renderProgress(); $("#checkout").classList.add("hidden");
    toast(`Confirmed: ${meal.name}. One credit is held for tomorrow.`);
  });
  $("#checkout").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
async function request(path) {
  const response = await fetch(path); const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Could not reach Swiggy MCP."); return data;
}
function arrayFromResult(value) {
  if (Array.isArray(value)) return value;
  if (!value || typeof value !== "object") return [];
  for (const key of ["restaurants", "data", "items", "results"]) if (Array.isArray(value[key])) return value[key];
  for (const nested of Object.values(value)) { const found = arrayFromResult(nested); if (found.length) return found; }
  return [];
}
function nameFor(item) { return item.name || item.restaurantName || item.restaurant?.name || "Restaurant"; }
function subFor(item) {
  const bits = [item.cuisines, item.rating ? `★ ${item.rating}` : null, item.distance ? `${item.distance} away` : null, item.costForTwo ? `₹${item.costForTwo} for two` : null].filter(Boolean);
  return Array.isArray(bits[0]) ? [...bits[0], ...bits.slice(1)].join(" · ") : bits.join(" · ") || "Live Swiggy result";
}
function renderResults(target, title, payload) {
  const list = arrayFromResult(payload.results).slice(0, 4);
  if (!list.length) { target.innerHTML = `<p class="results-label">${title}</p><p style="font-size:12px;margin:0;color:#666">Connected successfully, but no matching restaurants were returned. Try another search in Swiggy.</p>`; }
  else target.innerHTML = `<p class="results-label">${title} · LIVE RESULTS</p><div class="result-list">${list.map(item => `<div class="result"><div><b>${nameFor(item)}</b><span>${subFor(item)}</span></div><span>via MCP</span></div>`).join("")}</div>`;
  target.classList.remove("hidden");
}
async function updateConnection() {
  try {
    const status = await request("/api/swiggy/status"); const button = $("#connectButton");
    if (status.connected) { button.textContent = "✓ Swiggy MCP connected"; button.classList.add("connected"); $("#mcpStatus").textContent = "Live MCP connected"; $("#mcpStatus").classList.add("live"); }
  } catch (_) { /* local UI still works if the server has not started */ }
}
async function liveFood() {
  const button = $("#liveFoodButton"); button.disabled = true; button.textContent = "Searching…";
  try { const data = await request("/api/swiggy/food?query=thali"); renderResults($("#foodResults"), "Swiggy Food MCP · near your saved address", data); }
  catch (error) { toast(error.message); } finally { button.disabled = false; button.textContent = "Search live Food"; }
}
async function liveDineout() {
  const button = $("#dineoutButton"); button.disabled = true; button.textContent = "Finding live picks…";
  try { const data = await request("/api/swiggy/dineout?query=casual dining"); renderResults($("#dineoutResults"), "Swiggy Dineout MCP · Indore", data); }
  catch (error) { toast(error.message); } finally { button.disabled = false; button.textContent = "Find Dineout picks"; }
}

$("#connectButton").addEventListener("click", () => { window.location.href = "/auth/swiggy/start"; });
$("#liveFoodButton").addEventListener("click", liveFood); $("#dineoutButton").addEventListener("click", liveDineout);
$("#rulesButton").addEventListener("click", () => $("#rulesDialog").showModal()); $("#providerButton").addEventListener("click", () => $("#providerDialog").showModal());
document.querySelectorAll("[data-close]").forEach(button => button.addEventListener("click", () => document.getElementById(button.dataset.close).close()));
renderProgress(); renderPicks(); updateConnection();
if (new URLSearchParams(location.search).get("connected")) toast("Swiggy MCP connected. You can now load live Food and Dineout results.");
