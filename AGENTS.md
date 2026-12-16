# Local deployment preference

- For normal local use, start only the production service with `pnpm start` at `http://127.0.0.1:8091/`.
- Treat port 8091 as the fixed operating port. Do not start the development server on 8092 unless the user explicitly requests development mode.
