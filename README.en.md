# nextcore-agent-public

[Tiếng Việt](README.md)

A self-hosted conversation CRM. Customers write in web chat; an Agent answers from your rules, product table and documents, and hands over to a person when it is not sure. One business per server, all data in one SQLite file. Built-in replies and code identifiers are in Vietnamese.

## Try it

You need Docker with Compose.

```
docker compose up -d --build --wait
bash cong-cu/thu-compose.sh
```

Then open `http://127.0.0.1:8080`. The first run loads sample data for a coffee shop from `mau/`. Without Docker, install Node.js 24 and run `npm start`.

Without a model, the Agent answers from rules and the product table only and calls a person for everything else. To let it answer from documents, copy `.env.example` to `.env`, set `LLM_URL`, `LLM_KEY` and `LLM_MODEL` for any OpenAI-style API with tool calling, and run `docker compose up -d` again. Customer messages are then sent to the service you chose.

The admin API is under `/api/quan-tri/`; the endpoint table is in the [Vietnamese README](README.md). Print the generated admin key with `docker compose exec -T crm node may-chu/chay.mjs khoa`. Put the server behind an HTTPS reverse proxy before exposing it.

## NextCore Connector

`connector/` runs on your own machine, keeps the platform session there and only makes outbound calls. This repo has the protocol, the core, the installers, a conformance suite and two adapters: personal Zalo, and a read-only database adapter (MySQL/MariaDB, PostgreSQL).

**Zalo does not allow automating a personal account and may restrict or lock it.** The adapter therefore lives apart in `connector/bo-noi-zalo/`, is not part of the installers, stays off after you install it, and only turns on once you accept the risk. Only the two adapter folders use npm packages. The Vietnamese README has the build commands. The sample server has the API but no screen for scanning the QR code yet.

The database adapter is in `connector/bo-noi-csdl/` and builds the same way. It only runs `SELECT` and keeps the password on your machine. The sample server does not store the products it sends yet.

## Not here yet

A staff inbox, an embeddable chat widget, adapters for Telegram, Facebook Pages, Zalo OA and TikTok, multiple businesses or staff roles, and attachments.

## Tests and license

`npm test` needs Node.js 24 and no packages. `npm run quet` scans for secrets before you push. Report vulnerabilities through the repo's Security tab, not a public issue.

[Apache 2.0](LICENSE). The NextCore name and logo are not covered by the license; see [NOTICE](NOTICE).
