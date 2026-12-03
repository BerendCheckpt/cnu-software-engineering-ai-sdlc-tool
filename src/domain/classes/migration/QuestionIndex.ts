import type { OpenQuestion } from "../../interfaces/migration/OpenQuestion.js";
import type { QuestionIndexResult } from "../../types/migration/QuestionIndexResult.js";
import type { QuestionStatus } from "../../types/migration/QuestionStatus.js";

/** Status words as written in the table, with the marker each one gets. */
const STATUS_WORDS: { status: QuestionStatus; word: string; mark: string }[] = [
  { status: "answered", word: "ANSWERED", mark: "✅" },
  { status: "blocking", word: "BLOCKING", mark: "⛔" },
  { status: "needs-attention", word: "NEEDS ATTENTION", mark: "⚠️" },
  { status: "skipped", word: "SKIPPED", mark: "⏭️" },
];

/**
 * Other words older `QUESTIONS.md` files start a status with, as found in the plugin repos on 2026-11-12. A cell is
 * read by its leading word only: "HALF ANSWERED" or "PARTLY ANSWERED" is not answered.
 */
const KNOWN_WORDS: { word: string; status: QuestionStatus }[] = [
  { word: "DONE", status: "answered" },
  { word: "DECIDED", status: "answered" },
  { word: "PORTED", status: "answered" },
  { word: "VERIFIED", status: "answered" },
  { word: "CLOSED", status: "skipped" },
  { word: "NOT REQUIRED", status: "skipped" },
  { word: "DEFERRED", status: "skipped" },
  { word: "INFORMATIONAL", status: "skipped" },
  { word: "OPEN", status: "needs-attention" },
  { word: "ASKED", status: "needs-attention" },
  { word: "CONFIRM", status: "needs-attention" },
  { word: "SIGN-OFF", status: "needs-attention" },
  { word: "PARTLY", status: "needs-attention" },
  { word: "HALF", status: "needs-attention" },
  { word: "PART", status: "needs-attention" },
];

/** `Q1`, or `A1` in files that number answers apart. */
const QUESTION_ID = /\b([QA])(\d+)\b/i;

/**
 * The question index of a migration: the `| # | Status | Topic |` table that Shiva writes at the top of
 * `QUESTIONS.md`, and that aisdlc writes in its own plans. The table is authoritative for status.
 */
export class QuestionIndex {
  private constructor(private readonly questions: OpenQuestion[]) {}

  /** Reads the first index table. Older Shiva formats name the status column `Blocking`; both are read. */
  static parse(markdown: string): QuestionIndexResult {
    const lines = markdown.split(/\r?\n/);
    const header = lines.findIndex((l) => isIndexHeader(cells(l)));
    if (header < 0) return { kind: "unrecognised", reason: "no | # | Status | Topic | table" };

    const questions: OpenQuestion[] = [];
    for (const line of lines.slice(header + 2)) {
      if (!line.trim().startsWith("|")) break;
      const [idCell = "", statusCell = "", ...rest] = cells(line);
      const id = QUESTION_ID.exec(idCell);
      if (!id) return { kind: "unrecognised", reason: `row without a question id: ${line.trim()}` };
      const [, letter = "", digits = ""] = id;
      const { status, mapped } = statusOf(statusCell);
      questions.push({
        id: `${letter.toUpperCase()}${digits}`,
        status,
        topic: rest.join(" | ").trim(),
        ...(mapped ? { rawStatus: statusCell } : {}),
      });
    }
    return { kind: "index", questions };
  }

  /** The same table, so one parser reads both Shiva's questions and aisdlc's. */
  static render(questions: OpenQuestion[]): string[] {
    return new QuestionIndex(questions).rows();
  }

  /** Questions that stop a migration until a human answers them. */
  static open(questions: OpenQuestion[]): OpenQuestion[] {
    return new QuestionIndex(questions).openQuestions();
  }

  private rows(): string[] {
    return [
      "| # | Status | Topic |",
      "|---|---|---|",
      ...this.questions.map((q) => {
        const s = STATUS_WORDS.find((w) => w.status === q.status);
        if (!s) throw new Error(`No status word for question status ${q.status}.`);
        return `| ${q.id} | ${s.mark} **${s.word}** | ${q.topic.replaceAll("|", "\\|")} |`;
      }),
    ];
  }

  private openQuestions(): OpenQuestion[] {
    return this.questions.filter((q) => q.status === "blocking" || q.status === "needs-attention");
  }
}

/** The cells of a table row, without the outer pipes; an escaped `\|` stays in its cell. */
function cells(line: string): string[] {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return [];
  return trimmed.replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replaceAll("\\|", "|"));
}

function isIndexHeader(row: string[]): boolean {
  const [id, status, topic] = row.map((c) => c.toLowerCase());
  return row.length === 3 && id === "#" && (status === "status" || status === "blocking") && topic === "topic";
}

/**
 * The status by the cell's leading word: one of the four status words, else a known older word. Any other word, or
 * an empty cell, counts as needing attention, so a status nobody can read never looks answered.
 */
function statusOf(cell: string): { status: QuestionStatus; mapped: boolean } {
  // Leading markers and markup (emoji such as ℹ, which Unicode calls a letter, `**`, `_`) are not part of the word.
  const text = cell.toUpperCase().replace(/^[^A-Z]+/, "");
  const starts = (word: string) => text.startsWith(word) && !/^[A-Z-]/.test(text.slice(word.length));
  const exact = STATUS_WORDS.find((w) => starts(w.word));
  if (exact) return { status: exact.status, mapped: false };
  return { status: KNOWN_WORDS.find((w) => starts(w.word))?.status ?? "needs-attention", mapped: true };
}
