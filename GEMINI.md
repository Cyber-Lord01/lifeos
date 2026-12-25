# LifeOS Workspace Rules

- **Backend Activation Sequence:** Whenever asked to activate or start the LifeOS backend, follow the `lifeos-dev-stack` skill: start the FastAPI server (`0.0.0.0:8000`), check and start `cloudflared tunnel --url http://localhost:8000` if it is off, and then start Expo (`npx expo start --host lan`) with `EXPO_PUBLIC_API_URL` set to the active Cloudflare HTTPS tunnel URL.
