import * as vscode from 'vscode';

/**
 * 文档存储接口。
 *
 * 现在只有「文本 JSON」一种实现，所有读写都从这里走。
 * 将来如果换成二进制容器（模型 + blob），只需要再写一个实现，
 * 调用方（editorProvider 里的各个命令）不用改。
 */
export interface BoardStore {
  /** 读当前内容 */
  read(): string;
  /** 用新内容替换文档；`label` 留给将来的操作对象/撤销标签用 */
  write(next: string, label: string): Promise<void>;
}

/** 一次可撤销的改动。现在由 VS Code 的撤销栈管理，将来会用来喂自定义撤销栈。 */
export interface EditOperation {
  readonly label: string;
  undo(): Promise<void>;
  redo(): Promise<void>;
}

/**
 * 文本实现：把整份 JSON 写成文本。
 *
 * 写入时只替换「实际变化的那一段」（公共前缀/后缀之外的部分），
 * 这样拖一次便签只改几个字符，撤销栈里也不会塞进整篇文档。
 */
export class TextDocumentBoardStore implements BoardStore {
  constructor(private readonly document: vscode.TextDocument) {}

  read(): string {
    return this.document.getText();
  }

  async write(next: string, label: string): Promise<void> {
    const current = this.read();
    if (next === current) {
      return;
    }

    const start = commonPrefix(current, next);
    const suffix = commonSuffix(current, next, start);
    const currentEnd = current.length - suffix;
    const nextEnd = next.length - suffix;

    const edit = new vscode.WorkspaceEdit();
    edit.replace(
      this.document.uri,
      new vscode.Range(this.document.positionAt(start), this.document.positionAt(currentEnd)),
      next.slice(start, nextEnd),
    );

    // label 暂时只用于给未来的自定义撤销栈留位置
    void label;
    await vscode.workspace.applyEdit(edit);
  }
}

/** 两段文本从头开始相同的字符数 */
function commonPrefix(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let index = 0;
  while (index < limit && a.charCodeAt(index) === b.charCodeAt(index)) {
    index += 1;
  }
  return index;
}

/** 两段文本从末尾开始相同的字符数（不越过已经算作前缀的部分） */
function commonSuffix(a: string, b: string, prefix: number): number {
  const limit = Math.min(a.length, b.length) - prefix;
  let count = 0;
  while (
    count < limit &&
    a.charCodeAt(a.length - 1 - count) === b.charCodeAt(b.length - 1 - count)
  ) {
    count += 1;
  }
  return count;
}
