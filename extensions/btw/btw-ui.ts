/**
 * btw-ui — dynamic-height bottom-slot overlay for /btw.
 *
 * Layout (grows with content, bottom-anchored, max = terminal height):
 *   banner (theme.bg stripe, padded to width)        sticky top
 *   blank
 *   history  — "/btw <q>" (accent prefix + muted text), left-padded 2 cols
 *   echo     — "/btw <q>" (accent prefix + muted text), left-padded 2 cols
 *   blank
 *   answer   — body wrapped at width-2, left-padded 2 cols
 *   blank
 *   footer   — key hints (dim)                       sticky bottom
 *
 * Keys:
 *   Esc → abort in-flight call + dismiss
 *   ↑/↓ → scroll (when content exceeds terminal)
 *   x   → clear current-session /btw history
 */

import type { ExtensionCommandContext, Theme } from "@earendil-works/pi-coding-agent";
import type { OverlayOptions } from "@earendil-works/pi-tui";
import {
	type Component,
	Key,
	matchesKey,
	type TUI,
	truncateToWidth,
	visibleWidth,
	wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import { type BtwTurn, userMessageText, assistantMessageText } from "./btw.js";

const BTW_MAX_HEIGHT_RATIO = 0.85;

const BTW_OVERLAY_OPTIONS: OverlayOptions = {
	anchor: "bottom-center",
	width: "100%",
	maxHeight: `${BTW_MAX_HEIGHT_RATIO * 100}%`,
	margin: { left: 0, right: 0, bottom: 0 },
};

const SIDE_PAD = "  "; // 2-col left gutter for history, echo, footer
const ANSWER_PAD = "    "; // 4-col left gutter for answer body
const BTW_LITERAL = "/btw";
const PENDING_GLYPH = "…";
const FOOTER_SCROLL = "↑/↓ to scroll";
const FOOTER_CLEAR = "x to clear history";
const FOOTER_DISMISS = "Esc to dismiss";
const FOOTER_SEP = " · ";

type Mode = "pending" | "answer" | "error";

export interface ShowBtwOverlayParams {
	ctx: ExtensionCommandContext;
	question?: string;
	history: BtwTurn[];
	controller?: AbortController;
	onClearHistory: () => void;
	isHistoryOnly?: boolean;
}

export interface ShowBtwOverlayResult {
	overlayPromise: Promise<void>;
	controllerReady: Promise<BtwOverlayController>;
}

export class BtwOverlayController implements Component {
	private mode: Mode = "pending";
	private answer = "";
	private error = "";
	private scrollOffset = 0;
	private history: BtwTurn[];

	constructor(
		private readonly question: string,
		history: BtwTurn[],
		private readonly theme: Theme,
		private readonly tui: TUI,
		private readonly done: (result?: undefined) => void,
		private readonly controller: AbortController | undefined,
		private readonly onClearHistory: () => void,
		private readonly isHistoryOnly: boolean,
	) {
		this.history = [...history];
	}

	setAnswer(text: string): void {
		this.mode = "answer";
		this.answer = text;
		this.tui.requestRender();
	}

	setError(message: string): void {
		this.mode = "error";
		this.error = message;
		this.tui.requestRender();
	}

	handleInput(data: string): void {
		if (matchesKey(data, Key.escape)) {
			this.controller?.abort();
			this.done();
			return;
		}
		if (matchesKey(data, Key.up)) {
			this.scrollOffset = Math.max(0, this.scrollOffset - 1);
			this.tui.requestRender();
			return;
		}
		if (matchesKey(data, Key.down)) {
			this.scrollOffset = this.scrollOffset + 1;
			this.tui.requestRender();
			return;
		}
		if (matchesKey(data, "x")) {
			this.history = [];
			this.onClearHistory();
			this.scrollOffset = 0;
			this.tui.requestRender();
			return;
		}
	}

	render(width: number): string[] {
		const historyLines = this.history.flatMap((h) => [
			this.historyLine(userMessageText(h.userMessage), width),
			...this.historyAnswerLine(assistantMessageText(h.assistantMessage), width),
		]);

		let natural: string[];

		if (this.isHistoryOnly) {
			const title = SIDE_PAD + this.theme.fg("accent", "/btw history");
			const footerAvail = Math.max(1, width - SIDE_PAD.length);
			const footerParts: string[] = [FOOTER_CLEAR, FOOTER_DISMISS];
			const footer =
				SIDE_PAD +
				truncateToWidth(
					this.theme.fg("dim", footerParts.join(FOOTER_SEP)),
					footerAvail,
					"…",
					false,
				);
			const separator = this.theme.fg("dim", "─").repeat(Math.max(0, width - 2));
			natural = [title, separator, "", ...historyLines, "", footer];
		} else {
			const banner = this.renderBanner(width);
			const echoLine = this.echoLine(this.question, width);
			const answerLines = this.renderAnswer(width);
			const footerAvail = Math.max(1, width - SIDE_PAD.length);
			const footerParts: string[] = [];
			if (this.mode !== "pending") footerParts.push(FOOTER_SCROLL);
			if (this.history.length > 0) footerParts.push(FOOTER_CLEAR);
			footerParts.push(FOOTER_DISMISS);
			const footer =
				SIDE_PAD +
				truncateToWidth(
					this.theme.fg("dim", footerParts.join(FOOTER_SEP)),
					footerAvail,
					"…",
					false,
				);
			natural = [
				banner,
				"",
				...historyLines,
				echoLine,
				"",
				...answerLines,
				"",
				footer,
			];
		}

		// Clip to terminal height if we overflow
		const termRows = (this.tui.terminal as { rows?: number }).rows ?? 24;
		const maxRows = Math.max(4, Math.floor(termRows * BTW_MAX_HEIGHT_RATIO));
		if (natural.length <= maxRows) {
			return natural;
		}
		const excess = natural.length - maxRows;
		if (this.scrollOffset > excess) this.scrollOffset = excess;
		const start = excess - this.scrollOffset;
		return natural.slice(start, start + maxRows);
	}

	invalidate(): void {
		// no-op — render recomputes from state each cycle
	}

	private renderBanner(width: number): string {
		const prefix = `${SIDE_PAD}${BTW_LITERAL} `;
		const prefixWidth = visibleWidth(prefix);
		const qAvail = Math.max(0, width - prefixWidth);
		const qTrunc = truncateToWidth(this.question, qAvail, "…", false);
		const raw = prefix + qTrunc;
		const padded = raw + " ".repeat(Math.max(0, width - visibleWidth(raw)));
		return this.theme.bg(
			"customMessageBg",
			this.theme.fg("customMessageText", padded),
		);
	}

	private stripMarkdown(text: string): string {
		return text
			.replace(/\*\*([^*]+?)\*\*/g, "$1")  // bold
			.replace(/\*([^*]+?)\*/g, "$1")  // italic
			.replace(/`([^`]+?)`/g, "$1")  // inline code
			.replace(/#{1,6}\s+/g, "")  // headings
			.replace(/\[([^\]]+?)\]\([^)]+?\)/g, "$1")  // links
			.replace(/\s+/g, " ")
			.trim();
	}

	private historyLine(question: string, width: number): string {
		const qAvail = Math.max(0, width - SIDE_PAD.length - 2);
		const qClean = this.stripMarkdown(question.replace(/\s+/g, " "));
		const trunc = truncateToWidth(qClean, qAvail, "…", false);
		return SIDE_PAD + this.theme.fg("accent", "> ") + this.theme.fg("muted", trunc);
	}

	private historyAnswerLine(answer: string, width: number): string[] {
		const aAvail = Math.max(1, width - ANSWER_PAD.length);
		const aClean = this.stripMarkdown(answer.replace(/\s+/g, " "));
		const lines = wrapTextWithAnsi(aClean, aAvail);
		return lines.map((l) => ANSWER_PAD + this.theme.fg("dim", l));
	}

	private echoLine(question: string, width: number): string {
		const bodyAvail = Math.max(1, width - SIDE_PAD.length - 2);
		const qClean = this.stripMarkdown(question.replace(/\s+/g, " "));
		const qTrunc = truncateToWidth(qClean, bodyAvail, "…", false);
		return `${SIDE_PAD + this.theme.fg("accent", "> ") + this.theme.fg("muted", qTrunc)}`;
	}

	private wrapBodyLines(
		text: string,
		bodyWidth: number,
		colorFn?: (s: string) => string,
	): string[] {
		const out: string[] = [];
		for (const ln of text.split("\n")) {
			const src = ln.length === 0 ? " " : ln;
			const colored = colorFn ? colorFn(src) : src;
			out.push(...wrapTextWithAnsi(colored, bodyWidth));
		}
		return out;
	}

	private renderAnswer(width: number): string[] {
		const bodyWidth = Math.max(1, width - ANSWER_PAD.length);
		const indent = (lines: string[]) => lines.map((l) => ANSWER_PAD + l);

		if (this.mode === "pending") {
			return indent([this.theme.fg("warning", PENDING_GLYPH)]);
		}
		if (this.mode === "error") {
			return indent(
				this.wrapBodyLines(this.error, bodyWidth, (s) =>
					this.theme.fg("error", s),
				),
			);
		}
		return indent(this.wrapBodyLines(this.answer, bodyWidth));
	}
}

export function showBtwOverlay(
	params: ShowBtwOverlayParams,
): ShowBtwOverlayResult {
	let resolveReady!: (controller: BtwOverlayController) => void;
	const controllerReady = new Promise<BtwOverlayController>((resolve) => {
		resolveReady = resolve;
	});

	const question = params.question ?? "";

	const overlayPromise = params.ctx.ui.custom<void>(
		(tui, theme, _kb, done) => {
			const controller = new BtwOverlayController(
				question,
				params.history,
				theme,
				tui,
				done,
				params.controller,
				params.onClearHistory,
				params.isHistoryOnly ?? false,
			);
			resolveReady(controller);
			return controller;
		},
		{ overlay: true, overlayOptions: BTW_OVERLAY_OPTIONS },
	);

	return { overlayPromise, controllerReady };
}
