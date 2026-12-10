<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# VeriQuest frontend

React frontend for the VeriQuest Flask API in the sibling `veriquest_backend` folder.

## Run locally

Prerequisites: Node.js and Python with the backend requirements installed.

1. Install frontend dependencies with `npm install` in this folder.
2. Install backend dependencies from `..\veriquest_backend\veriquest_backend` using `pip install -r requirements.txt`.
3. Start the Flask server with `python app.py` from that backend folder.
4. Start the frontend with `npm run dev` here and open http://localhost:3000.

The Vite development server proxies `/api` requests to `http://127.0.0.1:5000`. In development mode, the OTP endpoint returns a preview code in the login screen. Production deployments should route `/api/*` to the Flask service on the same origin so the session cookie is retained.
