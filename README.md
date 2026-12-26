# Napkin

Chat your way to diagrams. See [IDEA.md](IDEA.md) for the brief.

A local MCP server (`server/index.js`) and an inline viewer (`server/viewer.html`). No dependencies, no network.
The diagram is saved to `~/napkin/diagram.json` (override with `NAPKIN_DIR`).

## Tools

- `draw_diagram`, `edit_diagram`, `get_diagram`, `zoom_view`
- `view_diagram`, only with `NAPKIN_SNAPSHOTS=1`: lets Claude see a picture of the drawing while developing

Layouts: `down`, `right`, `sequence`, `free`.

## Install

Build the extension and open it with Claude:

    zip -r napkin.mcpb manifest.json server

Or, for development, add this to `claude_desktop_config.json` and restart Claude:

    "napkin-dev": {
      "command": "node",
      "args": ["/path/to/napkin/server/index.js"],
      "env": { "NAPKIN_SNAPSHOTS": "1" }
    }

## Test

    node test.js
