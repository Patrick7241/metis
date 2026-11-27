# Metis documentation

Metis is an open-source workflow engine: draw a flow of steps, run it, and
watch every step as it happens. Durable by [Temporal](https://temporal.io),
Apache-2.0, runs entirely on your machine.

New here? Start with the [project README](https://github.com/mindlynx-ai/metis#readme)
for the two quickstarts (Docker and the CLI), then come back for the deeper guides.

To try the editor without connecting a service, go to **Workflows → New
workflow** and add a **Code** step. Open its editor, enter
`return { message: 'Hello from Metis' };`, and choose **Run this step** to see
the output. Use **Run** in the builder to save and run the whole draft once.
The builder links to that run's detail; saved workflows also have a **Runs**
link for recent records. **Publish** is separate: use it when you want to run
the workflow through a trigger or HTTP endpoint.

**Workflows** also lists runs in the connected Temporal namespace, including
runs started by a Temporal SDK. You can filter, inspect and manage runs as your
role allows. The **Saved definitions** section is only for workflows you can
open in the Metis builder; it does not import SDK code.

Use the globe menu to switch between English and Simplified Chinese. The
builder translates built-in step names, guides, settings and branch labels.
Custom names, code, field keys and workflow data stay as entered.

## Guides

- [Architecture](architecture.md) - the package map, the data flow, and the
  invariants that hold the system together.
- [Adding a node](adding-a-node.md) - how a new node type goes from catalogue
  entry to running handler.
- [Connectors](connectors.md) - the data-driven integration model: definitions,
  credentials, and the operation catalogue.
- [Running tests](running-tests.md) - the unit suites, the real-Temporal e2e
  suites, and the release gates.
- [Temporal coverage](temporal-coverage.md) - which operations Metis exposes and
  which still belong in Temporal Web UI, CLI or SDKs.
- [AI tools (MCP)](mcp.md) - let Claude and other MCP-capable tools browse the
  catalogue, build workflows and run them.

## Node reference

Every built-in node type, generated from the catalogue that also powers the
editor's palette and inspector Guide tab:

- [Node reference index](nodes/README.md)

## The project

- [Pricing](pricing.md) - what is free forever, and what the paid plan adds
- [Source on GitHub](https://github.com/mindlynx-ai/metis)
- [Contributing](https://github.com/mindlynx-ai/metis/blob/main/CONTRIBUTING.md)
- [Security policy](https://github.com/mindlynx-ai/metis/blob/main/SECURITY.md)
- [Changelog](https://github.com/mindlynx-ai/metis/blob/main/CHANGELOG.md)
- Metis Cloud: [metisflow.io](https://metisflow.io)
