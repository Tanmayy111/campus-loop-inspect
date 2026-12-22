# Campus Loop — Swiggy MCP prototype

A Swiggy-inspired, rules-based prototype for a student tiffin pack. It deliberately uses **no AI model and no API key**. The recommendation copy is produced by simple, inspectable rules in `public/app.js`.

## Run locally

1. Install Node.js 18 or newer.
2. Open this folder in VS Code.
3. In VS Code's terminal, run `npm start`.
4. Visit [http://localhost:3000](http://localhost:3000).
5. Click **Connect Swiggy MCP** and complete Swiggy's phone/OTP flow. This is OAuth with PKCE; no API key is used or stored in the project.

Once connected, **Search live Food** calls the Food MCP server (`get_addresses` then `search_restaurants`). **Load real Dineout picks** calls Dineout MCP (`search_restaurants_dineout`) using Indore coordinates. The in-app weekly credits, personalisation, provider forecast, and reward tier are intentionally shown as `Simulated app layer` because they are the proposed Campus Loop product, not Swiggy MCP tools.

## Demo flow

1. Connect Swiggy MCP (show the success state).
2. Choose one of three campus meals — generated with visible rules, not an LLM.
3. Confirm it and show the credit held at checkout.
4. Open the provider forecast to show tomorrow's known demand.
5. Complete the six-credit progress path and open the Sunday Dineout card.
6. Load real Dineout results if connected.

## Deployment

### Recommended: deploy the complete app on Render

This project is a Node.js web server, not a static-only website. `server.js` serves the files in `public/` and also implements the Swiggy OAuth callback and `/api/swiggy/*` endpoints. Netlify's static hosting does not run this server.

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint** and select this repository. Render will read `render.yaml` and create the Node web service.
3. Wait for the deployment to finish, then open the Render service URL. The homepage should load there.
4. In the Render service's environment settings, optionally set `APP_URL` to the exact public Render URL (for example, `https://your-service.onrender.com`, without a trailing slash).
5. Use the public HTTPS URL for the Swiggy OAuth flow. If Swiggy requires callback registration/allowlisting, the callback URL is exactly `<APP_URL>/auth/swiggy/callback`.

The service uses the `PORT` environment variable supplied by Render. No API key or extra npm dependency is required by this prototype.

### Netlify

`netlify.toml` configures Netlify to publish `public/`, which fixes the homepage 404 for a **static preview**. However, Netlify will not execute `server.js`; therefore Swiggy sign-in and live Food/Dineout MCP requests will not work from the Netlify-only deployment. Use the Render deployment above for the complete, functional prototype.

For local development, run `npm start` and visit `http://localhost:3000`. Swiggy's OAuth callback must use the exact public HTTPS URL in production; localhost is for development.

Do not deploy tokens or put them in source control. This prototype keeps tokens only in server memory, so sign-in resets when the server restarts.

## Honest prototype boundary

- **Real after sign-in:** OAuth, Food restaurant discovery, Dineout restaurant discovery.
- **Simulated on purpose:** Campus Loop credits, personalised ranking rules, provider allocation/headcount, fixed delivery windows, completion tier, Sunday reward eligibility.
- **Not included:** cart, checkout, payment, order placement, or table booking. They make external state changes and are unnecessary for this demonstration.

## Swiggy MCP evidence

- [Developer quickstart](https://mcp.swiggy.com/builders/docs/start/developer/)
- [OAuth / PKCE guide](https://mcp.swiggy.com/builders/docs/start/authenticate/)
- [Food ordering tool journey](https://mcp.swiggy.com/builders/docs/build/recipes/order-food/)
- [Dineout discovery tool journey](https://mcp.swiggy.com/builders/docs/build/recipes/book-a-table/)
