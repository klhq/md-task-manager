import { describe, expect, it } from 'bun:test';
import { COMMANDS, type CommandInfo } from '../core/config.js';
import { createStartWording, START_WORDING } from './generalView.js';

const OSS_START_TEXT = [
  '*Welcome to Md Task Manager\\!* 📎',
  '',
  '*Configuration*',
  '> Set up your timezone first:',
  '/settimezone \\- set your timezone',
  '/mytimezone \\- show your current timezone',
  '',
  '*Calendar Operations*',
  '> These operations sync with Google Calendar if configured:',
  '/add \\- add a new task',
  '/remove \\- remove a task by task name',
  '',
  '*Task Operations*',
  '/complete \\- mark a task as complete by task name',
  '/edit \\- edit a task by task name',
  '/clearcompleted \\- clear all completed tasks',
  '/sort \\- sort tasks by priority or time',
  '/undo \\- undo last task action',
  '',
  '*Information*',
  "/today \\- show today's tasks",
  '/list \\- list tasks \\(use: all, \\#tag\\)',
  '/about \\- show bot information and repository',
  '/search \\- search tasks by keyword',
  "/whatsnew \\- see what's new in this version",
  '',
  '*Getting Started:* Use /settimezone to configure your timezone before adding tasks\\.',
  '',
].join('\n');

describe('oss START_WORDING, as it is today', () => {
  it('is the welcome text with the commands of the bot in four sections', () => {
    expect(START_WORDING).toBe(OSS_START_TEXT);
  });
});

describe('createStartWording', () => {
  const commands: Record<string, CommandInfo> = {
    first: { desc: 'does the first thing (use: #tag)', category: 'config' },
    second: { desc: 'does the second thing', category: 'info' },
    third: { desc: 'does the third thing', category: 'config' },
  };

  it('lists the commands of each category in the order of the keys, and ends with the paragraph', () => {
    const text = createStartWording({
      commands,
      gettingStarted: '*Getting Started:* Say hello\\.',
    });

    expect(text).toBe(
      [
        '*Welcome to Md Task Manager\\!* 📎',
        '',
        '*Configuration*',
        '> Set up your timezone first:',
        '/first \\- does the first thing \\(use: \\#tag\\)',
        '/third \\- does the third thing',
        '',
        '*Calendar Operations*',
        '> These operations sync with Google Calendar if configured:',
        '',
        '',
        '*Task Operations*',
        '',
        '',
        '*Information*',
        '/second \\- does the second thing',
        '',
        '*Getting Started:* Say hello\\.',
        '',
      ].join('\n'),
    );
  });

  it('gives the oss text for the oss commands and paragraph', () => {
    expect(
      createStartWording({
        commands: COMMANDS,
        gettingStarted:
          '*Getting Started:* Use /settimezone to configure your timezone before adding tasks\\.',
      }),
    ).toBe(START_WORDING);
  });
});
