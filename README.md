# MDScribe

Medical documentation platform powered by AI. MDScribe helps doctors reduce documentation time by generating discharge letters, admission notes, and other clinical documents from structured inputs.

## Privacy & Hosting

Our short-term privacy position:

- Cloud-hosted usage should not be treated as safe for sensitive patient PII/PHI right now, but can be used to try out the MDScribe functionalities or use it for anonymous data. More on that in the docs.
- Self-hosting is the recommended path for users who need full control over where data is processed and stored.

## Install the demo

The demo in `apps/demo` is MDScribe on your own server: sign-in, a shared
template library and one page per template, where the AI fills the letter from
the case. You need Docker and an AI endpoint with an OpenAI-compatible API, such
as a vLLM or Ollama server or a hosted API.

1. Build the image:

   ```sh
   git clone https://github.com/ekpah/mdscribe.git
   cd mdscribe
   docker build -f apps/demo/Dockerfile -t mdscribe-demo .
   ```

2. Configure it in `apps/demo/deploy`:

   ```sh
   cd apps/demo/deploy
   cp .env.example .env
   cp mdscribe.example.json mdscribe.json
   mkdir data && sudo chown 1000 data
   ```

   In `.env`, set `MDSCRIBE_URL` to the address users open, such as
   `http://localhost:3000`, `BETTER_AUTH_SECRET` to the output of
   `openssl rand -base64 32`, `MDSCRIBE_ADMIN_PASSWORD` for the first admin,
   and the key of your AI endpoint. In `mdscribe.json`, set your endpoint's
   `baseURL` and the `model`. Scans and photos need text recognition under
   `plugins.documents.ocr`: a vision model from `providers`, as in the example,
   or Datalab (`{ "type": "datalab", "apiKeyEnv": "DATALAB_API_KEY" }`).
   Without it, only PDFs with a text layer can be read.

3. Start it:

   ```sh
   docker compose up -d
   ```

   Open `http://localhost:3000` and sign in as `admin`. Under "Nutzer
   verwalten" in the account menu, create an account for everyone who uses it.
   Then remove `MDSCRIBE_ADMIN_PASSWORD` from `.env`. A forgotten password is
   reset with `docker compose exec mdscribe mdscribe-user password <username>`.

The demo listens only on this machine. To reach it from other machines, set
`MDSCRIBE_PUBLISH=3000` in `.env`, or serve it over HTTPS with your certificate
in `certs/` and `docker compose --profile proxy up -d`. Accounts and templates
live in `data/`; back it up.

To run it without Docker, install [Bun](https://bun.sh), then from the
repository root run `bun install`, `bun run --cwd packages/markdoc-md build` and
`bun run --cwd apps/demo build`. In `apps/demo`, copy `.env.example` to `.env`
and `deploy/mdscribe.example.json` to `mdscribe.json`, fill both in, and start
it with `bun run start`.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and guidelines.

## Security

See [SECURITY.md](SECURITY.md) for our security policy and how to report vulnerabilities.

## License

MDScribe is open-source software licensed under the
[Apache License 2.0](LICENSE) (`Apache-2.0`). You may use, modify, distribute,
and self-host MDScribe, including for commercial purposes, subject to the
license terms. The MDScribe name and branding are not granted by the software
license.

Third-party components incorporated into MDScribe remain under their original
licenses. Earlier releases remain available under the licenses that accompanied
those releases. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for
incorporated source, assets, and dependencies with attribution requirements.

Our goal is to provide great software to doctors without the burden of
classical B2B software.
