/**
 * btw — Pi extension entry point.
 *
 * Registers /btw command + 2 lifecycle hooks (message_end snapshot,
 * session_compact/tree invalidation). No tool, no model picker, no disk
 * persistence. History lives in process-scoped globalThis state.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { registerBtwCommand, registerInvalidationHooks, registerMessageEndSnapshot } from "./btw.js";

export default function (pi: ExtensionAPI): void {
	registerBtwCommand(pi);
	registerMessageEndSnapshot(pi);
	registerInvalidationHooks(pi);
}
