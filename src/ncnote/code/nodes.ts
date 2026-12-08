import type { AnalyzedLineRef, Token } from './types';

/**
 * L1：平衡组树。
 *
 * 把一行 token 变成"广义节点"：普通 token 是 TokenNode，括号组是 GroupNode，
 * 组内还是节点序列。语言无关；括号对由调用方传入（默认 ()[]{}）。
 * 规则引擎（L3）只在这棵树上工作，不需要自己数括号。
 */

export type Node = TokenNode | GroupNode | ReducedNode;

export interface NodeBase {
  id: string;
  start: number;
  end: number;
}

export interface TokenNode extends NodeBase {
  kind: 'token';
  token: Token;
}

export interface GroupNode extends NodeBase {
  kind: 'group';
  open: Token;
  close?: Token;
  children: Node[];
  /** 括号是否配平（没配平说明这一行不完整） */
  balanced: boolean;
}

/** 规则匹配后压成的占位节点：保留 span 和它产出的 refs */
export interface ReducedNode extends NodeBase {
  kind: 'reduced';
  label: string;
  refs: AnalyzedLineRef[];
}

export interface BracketPair {
  open: string;
  close: string;
}

export const DEFAULT_BRACKET_PAIRS: BracketPair[] = [
  { open: '(', close: ')' },
  { open: '[', close: ']' },
  { open: '{', close: '}' },
];

export interface NodeTree {
  children: Node[];
  /** 有未配平的括号就是 true */
  incomplete: boolean;
}

interface OpenGroup {
  group: GroupNode;
  pair: BracketPair;
}

/**
 * 从 token 序列构建平衡组树。
 * 不配平的开括号保留为 balanced 的组（close 缺失），末尾标记 incomplete；
 * 不配平的闭括号保留为普通 token（不吞内容）。
 */
export function buildNodeTree(tokens: Token[], pairs: BracketPair[] = DEFAULT_BRACKET_PAIRS): NodeTree {
  const openerToPair = new Map<string, BracketPair>();
  const closerToPair = new Map<string, BracketPair>();
  for (const pair of pairs) {
    openerToPair.set(pair.open, pair);
    closerToPair.set(pair.close, pair);
  }

  const root: Node[] = [];
  const stack: OpenGroup[] = [];
  let counter = 0;
  let incomplete = false;

  const nextId = (prefix: string): string => {
    counter += 1;
    return `${prefix}${counter}`;
  };

  const children = (): Node[] => (stack.length > 0 ? (stack[stack.length - 1]?.group.children ?? root) : root);
  const append = (node: Node): void => {
    children().push(node);
  };

  for (const token of tokens) {
    const openPair = openerToPair.get(token.value);
    if (openPair) {
      const group: GroupNode = {
        id: nextId('g'),
        kind: 'group',
        start: token.start,
        end: token.end,
        open: token,
        children: [],
        balanced: false,
      };
      append(group);
      stack.push({ group, pair: openPair });
      continue;
    }

    const closePair = closerToPair.get(token.value);
    if (closePair) {
      const top = stack[stack.length - 1];
      if (top && top.pair.close === token.value) {
        top.group.close = token;
        top.group.end = token.end;
        top.group.balanced = true;
        stack.pop();
        continue;
      }
      // 不配平的闭括号：保留成普通 token，不吞内容
      incomplete = true;
      append({
        id: nextId('t'),
        kind: 'token',
        start: token.start,
        end: token.end,
        token,
      });
      continue;
    }

    append({
      id: nextId('t'),
      kind: 'token',
      start: token.start,
      end: token.end,
      token,
    });
  }

  if (stack.length > 0) {
    incomplete = true;
  }

  return { children: root, incomplete };
}

/** 深度优先按 id 找节点（expand 用） */
export function findNodeById(nodes: Node[], id: string): Node | undefined {
  for (const node of nodes) {
    if (node.id === id) {
      return node;
    }
    if (node.kind === 'group') {
      const found = findNodeById(node.children, id);
      if (found) {
        return found;
      }
    }
  }
  return undefined;
}

/** 展开成 token 列表（调试/旧的 token 规则用） */
export function flattenTokens(nodes: Node[]): Token[] {
  const out: Token[] = [];
  for (const node of nodes) {
    if (node.kind === 'token') {
      out.push(node.token);
    } else if (node.kind === 'group') {
      out.push(node.open);
      out.push(...flattenTokens(node.children));
      if (node.close) {
        out.push(node.close);
      }
    }
  }
  return out;
}
