import type { LanguageFn } from 'highlight.js';
import bash from 'highlight.js/lib/languages/bash';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dos from 'highlight.js/lib/languages/dos';
import http from 'highlight.js/lib/languages/http';
import ini from 'highlight.js/lib/languages/ini';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import plaintext from 'highlight.js/lib/languages/plaintext';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

/** Languages relevant for Microsoft 365 administration answers (keeps the bundle small). */
export const HIGHLIGHT_LANGUAGES: Record<string, LanguageFn> = {
  bash,
  csharp,
  css,
  diff,
  dos,
  http,
  ini,
  javascript,
  json,
  markdown,
  plaintext,
  powershell,
  python,
  shell,
  sql,
  typescript,
  xml,
  yaml,
};

export const HIGHLIGHT_ALIASES: Record<string, string[]> = {
  powershell: ['pwsh', 'ps1', 'psm1', 'psd1'],
  bash: ['sh', 'zsh'],
  dos: ['cmd', 'bat'],
  xml: ['html', 'svg'],
  csharp: ['cs'],
  javascript: ['js'],
  typescript: ['ts'],
  yaml: ['yml'],
};
