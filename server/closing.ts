// "I'm closing my computer" (server mode): every task on the person's paired computer moves to the server before the
// lid closes. A working agent hears it at its next step (`closingNote`): it finishes that step, commits its work in
// progress and pushes it to its branch, and ends its turn. Then, also for idle tasks, Taskdesk saves what is still not
// pushed in the task's folder on the computer (`wipScript`: a commit made in a temporary index, pushed to
// `taskdesk/wip-<task>`; the person's checkout, index and branch stay as they are), moves the task to the server and
// lets a task that was working go on there at once (`continueNote`). An agent that does not end within a minute is
// stopped and its task moves anyway, with a note. Until the computer connects again (or 15 min), the placement sends
// no new turns there (`closingNow`). The runner does the work (`closeComputer` in runner.ts); this file has the parts
// that are pure, tested in closing.test.ts.
import { sq } from './places.ts';

/** How long a working agent gets to finish its step and push. */
export const CLOSE_WAIT_MS = Number(process.env.TASKDESK_CLOSE_WAIT_MS || 60_000);

const closing = new Map<string, number>();
const keyOf = (person: string | null) => person ?? '';
/** The person said they close their computer: no new turns go there for now. */
export function markClosing(person: string | null, ms = 15 * 60_000) {
  closing.set(keyOf(person), Date.now() + ms);
}
/** The computer connected again: it takes turns again. */
export const clearClosing = (person: string | null) => void closing.delete(keyOf(person));
export function closingNow(person: string | null): boolean {
  const until = closing.get(keyOf(person));
  if (!until) return false;
  if (until > Date.now()) return true;
  closing.delete(keyOf(person));
  return false;
}

/** The branch Taskdesk pushes a task's leftover work to. */
export const wipBranch = (taskId: string) => `taskdesk/wip-${taskId}`;

/**
 * A shell script for the computer: in `dir`, push what is not on its remote yet without touching the checkout.
 * Prints one line: `clean`, `nogit`, `pushed <branch>` or `failed <reason>`.
 * - Uncommitted changes (untracked files too, .gitignore respected): a commit on top of HEAD made in a copy of the
 *   index, pushed to the task's wip branch.
 * - Only commits that are not pushed: the branch itself, unless it is the default branch (then the wip branch).
 */
export function wipScript(dir: string, taskId: string, message: string): string {
  const wip = wipBranch(taskId);
  return [
    `cd ${sq(dir)} 2>/dev/null || { echo nogit; exit 0; }`,
    `git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo nogit; exit 0; }`,
    `git remote get-url origin >/dev/null 2>&1 || { echo "failed no origin"; exit 0; }`,
    `export GIT_TERMINAL_PROMPT=0`,
    // A computer without a git identity still gets its commit.
    `git config user.email >/dev/null 2>&1 || export GIT_AUTHOR_NAME=Taskdesk GIT_AUTHOR_EMAIL=taskdesk@localhost GIT_COMMITTER_NAME=Taskdesk GIT_COMMITTER_EMAIL=taskdesk@localhost`,
    `b=$(git rev-parse --abbrev-ref HEAD 2>/dev/null)`,
    `def=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')`,
    `case "$b" in HEAD|main|master|"$def") onDefault=1 ;; *) onDefault=0 ;; esac`,
    `if [ -n "$(git status --porcelain 2>/dev/null | head -1)" ]; then`,
    `  t=$(mktemp) || { echo "failed mktemp"; exit 0; }`,
    // No index yet (a fresh clone of an empty repository): git makes a new one, never from an empty file.
    `  cp "$(git rev-parse --git-path index)" "$t" 2>/dev/null || rm -f "$t"`,
    `  GIT_INDEX_FILE="$t" git add -A >/dev/null 2>&1 && tree=$(GIT_INDEX_FILE="$t" git write-tree) || { rm -f "$t"; echo "failed git add"; exit 0; }`,
    `  rm -f "$t"`,
    `  parent=$(git rev-parse -q --verify HEAD) && c=$(git commit-tree "$tree" -p "$parent" -m ${sq(message)}) || c=$(git commit-tree "$tree" -m ${sq(message)}) || { echo "failed commit"; exit 0; }`,
    `  e=$(git push -q origin "$c:refs/heads/${wip}" 2>&1 >/dev/null) && echo "pushed ${wip}" || echo "failed $(printf %s "$e" | tr '\\n' ' ' | cut -c1-200)"`,
    `  exit 0`,
    `fi`,
    `ahead=$(git rev-list --count '@{u}..HEAD' 2>/dev/null || echo none)`,
    `[ "$ahead" = 0 ] && { echo clean; exit 0; }`,
    `[ "$ahead" = none ] && [ "$onDefault" = 1 ] && [ -z "$(git log --oneline -1 --not --remotes 2>/dev/null)" ] && { echo clean; exit 0; }`,
    `if [ "$onDefault" = 1 ]; then to=${sq(wip)}; else to="$b"; fi`,
    `e=$(git push -q origin "HEAD:refs/heads/$to" 2>&1 >/dev/null) && echo "pushed $to" || echo "failed $(printf %s "$e" | tr '\\n' ' ' | cut -c1-200)"`,
  ].join('\n');
}

export type WipResult = { kind: 'clean' | 'nogit' | 'pushed' | 'failed'; branch?: string; reason?: string };

export function parseWip(out: string, code: number | null): WipResult {
  const line = out.trim().split('\n').pop() ?? '';
  if (code === null) return { kind: 'failed', reason: 'the computer did not answer' };
  if (line === 'clean') return { kind: 'clean' };
  if (line === 'nogit') return { kind: 'nogit' };
  const m = /^pushed (\S+)/.exec(line);
  if (m) return { kind: 'pushed', branch: m[1] };
  return { kind: 'failed', reason: line.replace(/^failed\s*/, '').trim() || `exit ${code}` };
}

/** One line for the chat and the agent: what Taskdesk did with the work left in the folder on the computer. */
export function wipLine(r: WipResult, dir: string): string {
  if (r.kind === 'pushed') return `Taskdesk pushed the work that was not pushed in ${dir} on the computer to the branch \`${r.branch}\`.`;
  if (r.kind === 'failed') return `Taskdesk could not push the work left in ${dir} on the computer (${r.reason}): it stays there until the computer is back.`;
  return '';
}

/** For the agent on the computer: finish the step, commit and push, end the turn. */
export const closingNote = (n: string, server: string) =>
  `[Taskdesk: ${n} is closing the computer now.] Finish the step you are in and start no new one. Commit all your work in progress, also unfinished work (a WIP commit), and push it to its branch (never to the default branch: make a branch first when you are on it). Then end your turn with one line that names the branch. The task then goes on at once on ${server}, from that branch; work that is not pushed stays behind on the computer.`;

/** For the agent on the server, after the move. */
export const continueNote = (n: string, server: string, wip: string, stopped: boolean) =>
  `${n} closed the computer, so this task moved to ${server} and goes on here.${stopped ? ' Your last step on the computer did not end within a minute, so Taskdesk stopped it: check what it left.' : ''}${wip ? ` ${wip}` : ''} Get your work from its branch (fetch it here, in a worktree when the folder is shared), check where you stopped and continue.`;
