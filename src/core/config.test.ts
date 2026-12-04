import { describe, expect, it } from 'bun:test';
import { COMMANDS, Command } from './config.js';

describe('oss Command, as it is today', () => {
  it('has these commands, in this order', () => {
    expect<string[]>(Object.values(Command)).toEqual([
      'settimezone',
      'mytimezone',
      'today',
      'list',
      'add',
      'complete',
      'edit',
      'remove',
      'clearcompleted',
      'about',
      'sort',
      'search',
      'undo',
      'whatsnew',
    ]);
  });

  it('describes every command and puts it in one of four categories', () => {
    for (const command of Object.values(Command)) {
      expect(COMMANDS[command].desc.length).toBeGreaterThan(0);
      expect([
        'calendar-operation',
        'task-operation',
        'info',
        'config',
      ]).toContain(COMMANDS[command].category);
    }
    expect<string[]>(Object.keys(COMMANDS)).toEqual(Object.values(Command));
  });
});

describe('oss Command as a constant object', () => {
  it('is also a type that takes the value of a command', () => {
    const fromConstant: Command = Command.ADD;
    const fromLiteral: Command = 'add';

    expect(fromConstant).toBe('add');
    expect(fromLiteral).toBe(Command.ADD);
  });

  it('is not a type that takes any string', () => {
    // @ts-expect-error start is a command of pro and not one of oss
    const notACommand: Command = 'start';

    expect(Object.values(Command)).not.toContain(notACommand);
  });
});
