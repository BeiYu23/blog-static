/**
 * Minimal stand-in for the `vscode` module.
 *
 * Only what extension.ts touches: configuration, the command registry, quick pick, progress, and
 * the text-document plumbing. Enough to run the real command path in Node.
 */
const fs = require('node:fs/promises');

const state = {
  config: {},
  commands: new Map(),
  quickPickAnswer: undefined,
  messages: [],
  openedDocuments: [],
  workspaceRoot: undefined,
};

class Uri {
  constructor(fsPath) {
    this.fsPath = fsPath;
  }
  static file(p) {
    return new Uri(p);
  }
}

const ProgressLocation = { Notification: 15 };
const window = {
  activeTextEditor: undefined,
  async showWarningMessage(msg) {
    state.messages.push(['warn', msg]);
    return undefined;
  },
  async showErrorMessage(msg) {
    state.messages.push(['error', msg]);
    return undefined;
  },
  async showInformationMessage(msg) {
    state.messages.push(['info', msg]);
    return undefined;
  },
  async showQuickPick(items, opts) {
    state.messages.push(['quickpick', opts?.title ?? '', items]);
    // Mirror the real API: return one of the offered items, matched on label when a string is set.
    if (state.quickPickAnswer === undefined) return undefined;
    if (typeof state.quickPickAnswer === 'string') {
      return items.find((item) => item.label === state.quickPickAnswer) ?? items[0];
    }
    return state.quickPickAnswer;
  },
  async withProgress(_opts, task) {
    return task({ report() {} }, { isCancellationRequested: false });
  },
  async showTextDocument(doc) {
    state.openedDocuments.push(doc.fsPath ?? '(untitled)');
    return doc;
  },
};

const workspace = {
  get workspaceFolders() {
    return state.workspaceRoot ? [{ uri: Uri.file(state.workspaceRoot) }] : undefined;
  },
  getConfiguration(section) {
    return {
      get(key, fallback) {
        // The extension asks for the 'blogify' section then reads 'provider.kind', so try the
        // sectioned key first, then the bare one, then the flat dotted form tests write.
        const candidates = [section ? `${section}.${key}` : key, key, `blogify.${key}`];
        for (const id of candidates) {
          if (state.config[id] !== undefined) return state.config[id];
        }
        return fallback;
      },
    };
  },
  async openTextDocument(arg) {
    if (typeof arg === 'string') return { fsPath: arg, getText: async () => fs.readFile(arg, 'utf8') };
    if (arg?.fsPath) return { fsPath: arg.fsPath };
    return { fsPath: '(untitled)', content: arg?.content ?? '' };
  },
};

const commands = {
  registerCommand(id, handler) {
    state.commands.set(id, handler);
    return { dispose() {} };
  },
};

module.exports = {
  Uri,
  window,
  workspace,
  commands,
  ProgressLocation,
  __state: state,
};
