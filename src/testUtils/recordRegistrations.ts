import { Composer } from 'grammy';

/** One call that a bot made to register a handler on a composer. */
export interface Registration {
  /** `command`, `callbackQuery`, `use`, `on`, `hears` or `filter`. */
  method: string;
  /** The composer the call was made on. A bot is a composer too. */
  target: unknown;
  /** What was passed. */
  args: unknown[];
}

const METHODS = [
  'command',
  'callbackQuery',
  'use',
  'on',
  'hears',
  'filter',
] as const;

/**
 * Runs `load`, which builds a bot, and returns every handler it registered on
 * a grammY composer (a bot is one), in the order of the calls. The methods are
 * put back before it returns, also when `load` throws.
 *
 * Bun loads a module once per run, so a module that an earlier test already
 * imported registers nothing here. Load the bot through a query string
 * (`import('./bot.js?registrations')`) to run its own file again, and read only
 * what it registers on its own composers (see `summarizeRegistrations`).
 */
export const recordRegistrations = async (
  load: () => Promise<unknown>,
): Promise<Registration[]> => {
  const proto = Composer.prototype as unknown as Record<
    string,
    (...args: unknown[]) => unknown
  >;
  const original = new Map(METHODS.map((m) => [m, proto[m]]));
  const events: Registration[] = [];

  for (const method of METHODS) {
    const real = proto[method];
    proto[method] = function (this: unknown, ...args: unknown[]) {
      events.push({ method, target: this, args });
      return real.apply(this, args);
    };
  }
  try {
    await load();
  } finally {
    for (const method of METHODS) {
      proto[method] = original.get(method) as (...args: unknown[]) => unknown;
    }
  }
  return events;
};

export interface RegistrationSummary {
  /** Every command name, sorted. A command takes one name or a list. */
  commands: string[];
  /**
   * The callback queries on the composer of the commands, sorted, as text. A
   * list of data strings is joined with `|`.
   */
  callbacks: string[];
  /** What the bot itself listens for with `on`, such as `message:text`. */
  botHandlers: string[];
  /**
   * What was mounted with `use` on the bot or the composer of the commands, in
   * order: `composer` for a composer and the name of a middleware function.
   * `command:add` stands where `/add` is registered, so that it shows which
   * mounts come before the commands.
   */
  mounts: string[];
}

/**
 * Reduces the registrations to what a bot's own file decides. `bot` is the
 * default export of the module and `commandComposer` its `opComposer`. Anonymous
 * functions are left out of `mounts`, because they come from grammY's own
 * `command` and `on`, and so are the calls that the scene composers make on
 * themselves.
 */
export const summarizeRegistrations = (
  events: Registration[],
  bot: unknown,
  commandComposer: unknown,
): RegistrationSummary => {
  const commands: string[] = [];
  const callbacks: string[] = [];
  const mounts: string[] = [];
  const botHandlers: string[] = [];

  for (const { method, target, args } of events) {
    if (method === 'command') {
      const names = Array.isArray(args[0]) ? args[0] : [args[0]];
      commands.push(...names.map(String));
      if (names.includes('add')) mounts.push('command:add');
    } else if (method === 'callbackQuery' && target === commandComposer) {
      callbacks.push(
        Array.isArray(args[0]) ? args[0].join('|') : String(args[0]),
      );
    } else if (method === 'on' && target === bot) {
      botHandlers.push(String(args[0]));
    } else if (
      method === 'use' &&
      (target === bot || target === commandComposer)
    ) {
      for (const arg of args) {
        if (arg instanceof Composer) mounts.push('composer');
        else if (typeof arg === 'function' && arg.name) mounts.push(arg.name);
      }
    }
  }
  return {
    commands: commands.sort(),
    callbacks: callbacks.sort(),
    botHandlers,
    mounts,
  };
};
