import * as vscode from 'vscode';
import { analyzeLineWithSemantics } from './semantic';
import { supportedLanguages } from './languages';

let outputChannel: vscode.OutputChannel | undefined;

/** 调试命令：分析光标所在行，把结果打印到 Output 面板 */
export function registerAnalyzeCurrentLine(context: vscode.ExtensionContext): void {
  if (!outputChannel) {
    outputChannel = vscode.window.createOutputChannel('NickelCodeNotes 代码分析');
    context.subscriptions.push(outputChannel);
  }

  context.subscriptions.push(
    vscode.commands.registerCommand('nickelCodeNotes.analyzeCurrentLine', () => analyzeCurrentLine()),
  );
}

export async function analyzeCurrentLine(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    void vscode.window.showWarningMessage('先在编辑器里打开一个文件，把光标放到要分析的行上');
    return;
  }

  const channel = outputChannel ?? vscode.window.createOutputChannel('NickelCodeNotes 代码分析');
  const document = editor.document;
  const lineIndex = editor.selection.active.line;
  const lineText = document.lineAt(lineIndex).text;
  const languageId = document.languageId;
  const path = vscode.workspace.asRelativePath(document.uri, true);
  const stamp = new Date().toLocaleTimeString();

  channel.appendLine(`[${stamp}] ${path}:${lineIndex + 1}  (${languageId})`);
  channel.appendLine(`  line: ${lineText}`);
  channel.appendLine('  tokens/refs（语义补全后）：');

  const supported = supportedLanguages().includes(languageId);
  const analysis = supported
    ? await analyzeLineWithSemantics(document, lineIndex, languageId)
    : { refs: [], incomplete: false };
  const refs = analysis.refs;

  if (!supportedLanguages().includes(languageId)) {
    channel.appendLine(`  （${languageId} 还没有解析器；当前支持：${supportedLanguages().join(', ')}）`);
  } else if (refs.length === 0) {
    channel.appendLine('  （这一行没有识别出符号；可能是空行/注释，或规则还没覆盖）');
  } else {
    if (analysis.incomplete) {
      channel.appendLine('  （这一行不完整：括号/字符串/注释没有闭合，结果按已有内容给出）');
    }
    for (const ref of refs) {
      const range = `[${ref.start}, ${ref.end})`;
      channel.appendLine(
        `  - ${ref.refType.padEnd(12)} ${ref.kind.padEnd(10)} ${ref.name.padEnd(24)} ${range} conf=${ref.confidence.toFixed(2)} ${ref.source}`,
      );
    }
    channel.appendLine('  raw:');
    channel.appendLine(
      JSON.stringify(refs, null, 2)
        .split('\n')
        .map((line) => `  ${line}`)
        .join('\n'),
    );
  }
  channel.appendLine('');

  channel.show(true);
  void vscode.window.showInformationMessage(
    `已分析第 ${lineIndex + 1} 行：${refs.length} 条记录${analysis.incomplete ? '（行不完整）' : ''}，详见「NickelCodeNotes 代码分析」输出面板`,
  );
}
