import { formatInTimeZone } from 'date-fns-tz';
import { COMMANDS, Command, type CommandInfo } from '../core/config.js';
import type { Task } from '../core/types.js';
import { escapeMarkdownV2, formatTaskListStr } from '../utils/index.js';

export const getNoTextMessage = (command: Command): string =>
  `Please provide a task ${command === Command.ADD ? 'description' : 'name'} to ${command}`;

export const getNoTaskNameMessage = (command: Command): string =>
  `❌ Please provide a task ${command === Command.ADD ? 'description' : 'name'} (e.g., /${command} My Task${command === Command.ADD ? ' tomorrow at 15:00 for 2h' : ''})`;

export const TASK_NOT_FOUND_MESSAGE = '❌ Task not found!';

export const NO_TASK_MESSAGE = 'No tasks yet!';

export const getTodaysTasksMessage = (
  tasks: Task[],
  timezone: string,
  icon: string = '📅',
  title: string = "Today's Agenda",
): string => {
  const tasksStr = formatTaskListStr(tasks);
  const today = new Date();
  const formattedDate = formatInTimeZone(today, timezone, 'EEEE, MMM d');

  return `${icon} *${title}*\n${escapeMarkdownV2(formattedDate)} • ${tasks.length} task${tasks.length > 1 ? 's' : ''}\n━━━━━━━━━━━━━━━\n\n${tasksStr}`;
};

/**
 * The message that a new user sees: the commands of the bot in four sections,
 * in the order of the keys of `commands`, then the paragraph that tells the user
 * how to start. The descriptions are escaped here. `gettingStarted` is
 * MarkdownV2 that is already escaped.
 */
export const createStartWording = ({
  commands,
  gettingStarted,
}: {
  commands: Readonly<Record<string, CommandInfo>>;
  gettingStarted: string;
}): string => {
  const byCategory: Record<string, string[]> = {};
  for (const [command, { desc, category }] of Object.entries(commands)) {
    byCategory[category] ??= [];
    byCategory[category].push(`/${command} \\- ${escapeMarkdownV2(desc)}`);
  }
  const section = (category: string) => byCategory[category]?.join('\n') || '';

  return `*Welcome to Md Task Manager\\!* 📎

*Configuration*
> Set up your timezone first:
${section('config')}

*Calendar Operations*
> These operations sync with Google Calendar if configured:
${section('calendar-operation')}

*Task Operations*
${section('task-operation')}

*Information*
${section('info')}

${gettingStarted}
`;
};

export const START_WORDING = createStartWording({
  commands: COMMANDS,
  gettingStarted:
    '*Getting Started:* Use /settimezone to configure your timezone before adding tasks\\.',
});
