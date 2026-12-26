# Napkin: the idea

A rough brief for building this again from scratch. It describes what I want, not how the current code does it.

## In one line

Chat your way to diagrams. I say what I want, Claude draws it, and I watch it appear and keep changing it by talking.

## What it should feel like

- Like sketching on a napkin: quick, informal, no setup, no diagram editor to learn.
- "Draw the factory pattern" is enough to get a good picture.
- Follow-ups such as "add a database" or "zoom in on the login part" change the same diagram.
- The diagram shows up right in the chat and stays current.

## What it does

1. **Draw and change** a diagram from a description.
2. **Read it back**, so Claude edits what's there instead of guessing.
3. **Show it** in a live viewer: pan, zoom, light and dark.
4. **Point the view**: Claude can zoom to particular parts, or back out to everything.

## Kinds of diagrams

It should cover everyday software and thinking diagrams:

- Flowcharts
- Sequence diagrams
- Class and ER diagrams
- State and use case diagrams
- Mind maps, network diagrams, pipelines, timelines
- Free-form pictures (Venn, quadrants, Gantt)

Useful building blocks: a range of shapes, a few colors, labelled arrows with different ends (including dashed and thick), and labelled groups that can nest.

## Layout

Automatic by default, and readable: few crossing lines, no overlapping boxes or labels. Manual positions only for free-form pictures.

## Principles

- **Local only.** No network calls, no accounts. The diagram is a file on my computer.
- **Small.** As little code and as few moving parts as possible. No dependencies if it can be helped.
- **Simple for the model.** A few clear tools, and a simple description of nodes, arrows and groups.
- **Safe to edit.** A bad request gives a clear error and never wrecks the saved diagram.

## Shape of the thing

A desktop extension for Claude (`.mcpb`): a small local server plus an inline viewer (MCP Apps). One current diagram is enough to start.

## Where to start

1. Draw a simple box-and-arrow diagram and show it in the chat.
2. Read and update it.
3. Zoom and pan.
4. Add diagram types one at a time, checking each looks good before the next.

A way for Claude to see a picture of its own drawing helps a lot while developing. It should be off for normal use.
