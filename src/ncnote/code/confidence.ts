/** 统一置信度档位：不再让规则随手写 0.73 这种数值 */
export const CONFIDENCE = {
  /** 语言服务返回的结论 */
  semantic: 1,
  /** L2：结构 + 语义结果 */
  local: 0.9,
  /** L3：纯结构语法分析 */
  structure: 0.6,
  /** 通用兜底/猜测 */
  guess: 0.3,
} as const;

export type ConfidenceLevel = (typeof CONFIDENCE)[keyof typeof CONFIDENCE];
