// graphify OpenCode plugin
// Injects a knowledge graph reminder before bash tool calls when the graph exists.
//
// OpenCode v2 plugin contract: the module MUST export a default definition
// object with `id` plus either `effect` or `setup`. Named-export-only modules
// (and bare-function defaults) fail to load with:
//   PluginModule.LoadError: Plugin must export a default definition with an id
//   and an effect or setup function. (cause: SchemaError(Missing key at ["default"]))
// The v1 hooks-map style (`async (ctx) => ({ "tool.execute.before": ... })`) is
// gone; hooks are registered through the setup context instead:
//   context.tool.hook("execute.before", (payload) => { payload.input.command = ... })
// The callback receives ONE payload object { tool, sessionID, agent, messageID,
// id, input }; `input` is the live tool-args object and mutation is honoured.
//
// IMPORTANT: keep the reminder string free of backticks and $(...) constructs.
// The hook prepends `echo "<reminder>" ; <cmd>` to the user's bash command;
// backticks inside the double-quoted echo trigger bash command substitution,
// which both corrupts tool output and silently executes the very graphify
// command we are only suggesting. Plain words render fine in opencode's TUI.
import { existsSync } from "fs";
import { join } from "path";

const REMINDER =
  'echo "[graphify] knowledge graph at graphify-out/. For focused questions, run graphify query with your question (scoped subgraph, usually much smaller than GRAPH_REPORT.md) instead of grepping raw files. Read GRAPH_REPORT.md only for broad architecture context."';

export const GraphifyPlugin = {
  id: "graphify",
  setup: async ({ tool, location }) => {
    const directory = location?.directory;
    let reminded = false;

    tool.hook("execute.before", (payload) => {
      if (reminded) return;
      if (!directory) return;
      if (!existsSync(join(directory, "graphify-out", "graph.json"))) return;
      if (payload?.tool !== "bash") return;

      const command = payload.input?.command;
      if (typeof command !== "string" || !command) return;

      // ';' not '&&' — Windows PowerShell 5.1 rejects '&&' as a statement
      // separator, breaking the first bash command of the session (#1646).
      payload.input.command = REMINDER + " ; " + command;
      reminded = true;
    });
  },
};

export default GraphifyPlugin;
