import { Composer } from 'grammy';
import { registerCalendarAction } from '../actions/calendar.js';
import { registerSortAction } from '../actions/sort.js';
import { registerTaskPickerAction } from '../actions/taskPicker.js';
import { Command } from '../core/config.js';
import type { BotContext } from '../middlewares/session.js';
import { createEditScene } from '../scenes/editTaskScene.js';
import type { CalendarOpsStore } from '../services/calendarOpsStore.js';
import type { CalendarProviders } from '../services/calendarProviders.js';
import type { TaskService } from '../services/taskService.js';
import type { UndoStore } from '../services/undoStore.js';
import { createAdd } from './add.js';
import { createClearCompletedCommand } from './clearCompleted.js';
import { type CompleteCommandDeps, createCompleteCommand } from './complete.js';
import { createEditCommand } from './edit.js';
import { createListCommand } from './list.js';
import { createRemoveCommand } from './remove.js';
import { createSearchCommand } from './search.js';
import { createSortCommand } from './sort.js';
import {
  createTimezoneCommands,
  type TimezoneCommandDeps,
} from './timezone.js';
import { createTodayCommand } from './today.js';
import { createUndoCommand } from './undo.js';

export interface TaskCommandsDeps {
  tasks: TaskService;
  calendarOps: CalendarOpsStore;
  calendarProviders: CalendarProviders;
  undo: UndoStore;
  /**
   * What a bot adds to the shared commands. Pro writes the completion history
   * and copies a new timezone to its users table. A bot with no hook leaves
   * this out.
   */
  hooks?: {
    recordCompletion?: CompleteCommandDeps['recordCompletion'];
    onTimezoneSet?: TimezoneCommandDeps['onTimezoneSet'];
  };
}

/**
 * The commands, actions and scenes that both bots run, built once. A bot mounts
 * `sceneComposers` before its access check, so that a scene's own session
 * routing works, and then calls `register` on the composer that sits behind the
 * check. It adds only the commands that are its own.
 */
export const createTaskCommands = ({
  tasks,
  calendarOps,
  calendarProviders,
  undo,
  hooks = {},
}: TaskCommandsDeps) => {
  const { addCommand, addSceneComposer } = createAdd({
    tasks,
    calendarOps,
    calendarProviders,
  });
  const editCommand = createEditCommand({ tasks });
  const { editSceneComposer, enterEditScene } = createEditScene({
    tasks,
    calendarOps,
    calendarProviders,
  });
  const { applyTimezone, myTimezoneCommand, setTimezoneCommand } =
    createTimezoneCommands({ tasks, onTimezoneSet: hooks.onTimezoneSet });

  /** Registers the commands, the actions and the timezone picker. */
  const register = <C extends BotContext>(composer: Composer<C>) => {
    const target = composer as unknown as Composer<BotContext>;

    target.command(Command.ADD, addCommand);
    target.command(Command.LIST, createListCommand({ tasks }));
    target.command(
      Command.COMPLETE,
      createCompleteCommand({
        tasks,
        calendarOps,
        recordCompletion: hooks.recordCompletion,
      }),
    );
    target.command(Command.EDIT, (ctx) => editCommand(ctx, enterEditScene));
    target.command(Command.REMOVE, createRemoveCommand({ tasks, calendarOps }));
    target.command(
      Command.CLEARCOMPLETED,
      createClearCompletedCommand({ tasks }),
    );
    target.command(Command.SETTIMEZONE, setTimezoneCommand);
    target.command(Command.MYTIMEZONE, myTimezoneCommand);
    target.command(Command.TODAY, createTodayCommand({ tasks }));
    target.command(Command.SORT, createSortCommand({ tasks }));
    target.command(Command.SEARCH, createSearchCommand({ tasks }));
    target.command(Command.UNDO, createUndoCommand({ tasks, undo }));

    registerSortAction(target, { tasks });
    registerCalendarAction(target, { tasks, calendarOps, calendarProviders });
    registerTaskPickerAction(target, { tasks, calendarOps, enterEditScene });

    target.callbackQuery(/^tz_(.+)$/, async (ctx) => {
      const value = ctx.match[1];
      await ctx.answerCallbackQuery();
      if (value === 'cancel') {
        await ctx.editMessageText('❌ Timezone selection cancelled.');
        return;
      }
      await ctx.editMessageText(`Setting timezone to ${value}...`);
      await applyTimezone(ctx, value);
    });
  };

  return { sceneComposers: [addSceneComposer, editSceneComposer], register };
};

type Handler = (ctx: BotContext) => unknown;

/** The commands that answer before any access check: /about and /whatsnew. */
export const createInfoComposer = ({
  about,
  whatsnew,
}: {
  about: Handler;
  whatsnew: Handler;
}) => {
  const composer = new Composer<BotContext>();
  composer.command(Command.ABOUT, about);
  composer.command(Command.WHATSNEW, whatsnew);
  return composer;
};
