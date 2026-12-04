import * as vscode from 'vscode';
import { decodeBoardFile, encodeBoardFile } from './container';

/**
 * 工作文档：把「磁盘上的容器字节」和「内存里的 JSON 文本」隔开。
 *
 * 扩展里所有改写逻辑（便签、绳子、标题…）只面对 `getText()` / `write(text)`，
 * 不关心图片到底存在文本段还是二进制段——那是 container.ts 的事。
 */
export interface WorkingDocument {
  readonly uri: vscode.Uri;
  /** 当前文本段 JSON（图片是内联 base64，供上层渲染用） */
  getText(): string;
  /** 改写并立刻落盘（容器编码在 container.ts 里） */
  write(text: string, label: string): Promise<void>;
}

export class BoardDocument implements vscode.CustomDocument, WorkingDocument {
  readonly uri: vscode.Uri;

  private text: string;
  private savedText: string;
  private legacy: boolean;
  private readonly saveBytes: (bytes: Uint8Array) => Promise<void>;
  private readonly writeListeners = new Set<() => void>();
  /** 编辑历史：文本快照，够撤销一步即可（VS Code 自己也会记栈） */
  private readonly undoStack: string[] = [];
  private readonly redoStack: string[] = [];
  private static readonly MAX_HISTORY = 100;
  private readonly disposeEmitter = new vscode.EventEmitter<void>();
  readonly onDidDispose = this.disposeEmitter.event;

  constructor(
    uri: vscode.Uri,
    text: string,
    legacy: boolean,
    saveBytes: (bytes: Uint8Array) => Promise<void>,
  ) {
    this.uri = uri;
    this.text = text;
    this.savedText = text;
    this.legacy = legacy;
    this.saveBytes = saveBytes;
  }

  /** 每次写盘后回调（编辑器用它把新内容推给页面） */
  onDidWrite(listener: () => void): vscode.Disposable {
    this.writeListeners.add(listener);
    return new vscode.Disposable(() => this.writeListeners.delete(listener));
  }

  private notifyWrite(): void {
    for (const listener of this.writeListeners) {
      listener();
    }
  }

  getText(): string {
    return this.text;
  }

  /** 旧版纯 JSON 文件：首次写入时会自动升级成容器格式 */
  isLegacy(): boolean {
    return this.legacy;
  }

  setText(text: string): void {
    this.text = text;
  }

  /** 有未保存改动 */
  isDirty(): boolean {
    return this.text !== this.savedText;
  }

  /** 撤销：弹出上一份文本，当前文本压进重做栈 */
  undoText(): string | null {
    const previous = this.undoStack.pop();
    if (previous === undefined) {
      return null;
    }
    this.redoStack.push(this.text);
    this.text = previous;
    return previous;
  }

  /** 重做 */
  redoText(): string | null {
    const next = this.redoStack.pop();
    if (next === undefined) {
      return null;
    }
    this.undoStack.push(this.text);
    this.text = next;
    return next;
  }

  /** 外部覆盖（revert）：连历史一起清掉 */
  resetText(text: string): void {
    this.text = text;
    this.savedText = text;
    this.undoStack.length = 0;
    this.redoStack.length = 0;
  }

  getBytes(): Uint8Array {
    return encodeBoardFile(this.text);
  }

  /**
   * 提交一次编辑：只改内存 + 记一步历史，**不落盘**。
   * 真正的写盘交给 saveCustomDocument（Ctrl+S / 自动保存）。
   */
  async write(text: string, label: string): Promise<void> {
    void label;
    if (text === this.text) {
      return;
    }
    this.undoStack.push(this.text);
    if (this.undoStack.length > BoardDocument.MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack.length = 0;
    this.text = text;
    this.legacy = false;
    this.notifyWrite();
  }

  /** 落盘（保存命令走这里） */
  async flush(): Promise<void> {
    await this.saveBytes(encodeBoardFile(this.text));
    this.markSaved();
  }

  /** 标记当前内容为已保存（另存为之后调用） */
  markSaved(): void {
    this.savedText = this.text;
    this.legacy = false;
  }

  dispose(): void {
    this.disposeEmitter.fire();
    this.disposeEmitter.dispose();
  }
}
