@AGENTS.md

## Claude Code notes

`AGENTS.md` is the single source of rules for every coding agent; change rules
there, not here. This file keeps Claude-only notes.

## graphify (optional)

Use graphify only if both `graphify-out/graph.json` and the `graphify` command
exist. Otherwise search and read the code normally; do not install graphify or
build a graph for a task. The graph is not tracked in git.

If both exist, these can answer questions across files:
```bash
graphify query "what you want to understand"
graphify path "ComponentA" "ComponentB"
graphify explain "concept"
```

The graph can be older than the code: check its answers against the files. After
modifying code, run `graphify update .` to keep it current (AST-only, no API cost).
