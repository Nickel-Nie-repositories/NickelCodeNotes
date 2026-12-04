/**
 * 画板与外观面板共用的"纯绘制"部分。
 *
 * 这里只有几何和 SVG 图元，不碰画板状态（相机、选中、物理、弹窗），
 * 两边各自把自己的一份设置塞进来即可，保证预览和画板是同一套渲染。
 */
(function () {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  /** 端头形状（与 format.ts 的白名单一致） */
  const ROPE_ENDS = ['none', 'chevron', 'chevronIn', 'triangle', 'triangleFill', 'diamond', 'diamondFill'];

  /** 绳子形状设置：调用方用 setRopeSettings 覆盖 */
  const ROPE = {
    braid: { curve: 'catenary', sag: 45, rough: 0 },
    ribbon: { curve: 'catenary', sag: 45, gloss: 45, twist: 45 },
    chain: { curve: 'catenary', sag: 45 },
    cable: { curve: 'catenary', sag: 45, gloss: 55 },
    twisted: { curve: 'catenary', sag: 45, pitch: 55 },
    tape: { curve: 'catenary', sag: 45, gloss: 55 },
    line: { curve: 'catenary', sag: 45, dash: 45 },
    duo: { curve: 'catenary', sag: 45, period: 45, slant: 0 },
  };

  function setRopeSettings(partial) {
    if (!partial) {
      return;
    }
    for (const key of Object.keys(partial)) {
      if (!ROPE[key] || !partial[key]) {
        continue;
      }
      ROPE[key] = { ...ROPE[key], ...partial[key] };
    }
  }

  function getRopeSettings(key) {
    return ROPE[key] ?? ROPE.braid;
  }

  function svgNode(name, attrs) {
    const node = document.createElementNS(SVG_NS, name);
    for (const key of Object.keys(attrs)) {
      node.setAttribute(key, String(attrs[key]));
    }
    return node;
  }

  function num(value) {
    return Math.round(value * 100) / 100;
  }

  /** 每种绳子用自己的形状设置 */
  function curveConfigFor(style) {
    if (style === 'ribbon') {
      return ROPE.ribbon;
    }
    if (style === 'chain') {
      return ROPE.chain;
    }
    if (style === 'cable') {
      return ROPE.cable;
    }
    if (style === 'twisted') {
      return ROPE.twisted;
    }
    if (style === 'tape') {
      return ROPE.tape;
    }
    if (style.startsWith('duo')) {
      return ROPE.duo;
    }
    if (style === 'line' || style === 'dash' || style === 'double') {
      return ROPE.line;
    }
    return ROPE.braid;
  }

  /** 归一化的下垂形状：s ∈ [0,1]，中点 1、两端 0 */
  function sagShape(s, curve) {
    if (curve === 'parabola') {
      return 4 * s * (1 - s);
    }

    // 悬链线：把 cosh 曲线归一化到中点垂度为 1
    const k = 4.5;
    const denominator = 1 - Math.cosh(k / 2);
    return (Math.cosh(k * (s - 0.5)) - Math.cosh(k / 2)) / denominator;
  }

  /**
   * 中心线采样：沿两点连线走，再按设置的下垂形状**竖直向下**偏移。
   *
   * 为什么不用「垂直于连线的法线」：那样竖直的绳子会朝左/右鼓出去，
   * 而且两端上下颠倒时法线会翻转，中间出现一次方向跳变。
   * 重力方向永远是向下，所以统一朝下偏移，并按水平跨度缩放——
   * 越接近竖直，水平跨度越小，下垂自然收敛到 0。
   */
  function ropeCurve(from, to, config) {
    const settings = config ?? ROPE.braid;
    const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const ux = (to.x - from.x) / dist;
    const uy = (to.y - from.y) / dist;

    // 水平跨度：绳子的「有效下垂长度」
    const span = Math.abs(ux) * dist;
    const maxSag = Math.min(140, span * 0.22);
    const sag = maxSag * ((Number(settings.sag) || 0) / 100);
    const steps = Math.max(24, Math.round(dist / 6));
    const points = [];

    for (let i = 0; i <= steps; i += 1) {
      const s = i / steps;
      const offset = sag * sagShape(s, settings.curve);
      points.push({
        x: from.x + ux * dist * s,
        y: from.y + uy * dist * s + offset,
      });
    }

    return points;
  }

  /**
   * 中心线 → 之字形顶点：每隔一小段左右交替偏移。
   * 描边后边缘是波浪的，而不是一根直筒——这是麻绳质感的关键。
   */
  function ropeZigzag(points, width) {
    // 腿长 > 绳宽：每段斜边足够宽，叠起来才是圆柱而不是一条细 Z
    const amp = width * 0.15;
    const step = Math.max(4, width * 1.5);
    const verts = [{ x: points[0].x, y: points[0].y }];
    let sign = 1;
    let total = 0;
    let nextAt = step;

    for (let i = 1; i < points.length; i += 1) {
      const ax = points[i - 1].x;
      const ay = points[i - 1].y;
      const bx = points[i].x;
      const by = points[i].y;
      const segLen = Math.hypot(bx - ax, by - ay);
      if (segLen < 1e-6) {
        continue;
      }

      const tx = (bx - ax) / segLen;
      const ty = (by - ay) / segLen;

      // nextAt 每次严格 +step，所以循环一定收敛
      while (nextAt <= total + segLen) {
        const d = nextAt - total;
        const px = ax + tx * d;
        const py = ay + ty * d;
        verts.push({ x: px - ty * amp * sign, y: py + tx * amp * sign });
        sign = -sign;
        nextAt += step;
      }

      total += segLen;
    }

    const last = points[points.length - 1];
    verts.push({ x: last.x, y: last.y });
    return verts;
  }

  function polylinePath(points) {
    return points
      .map((point, index) => `${index === 0 ? 'M' : 'L'}${num(point.x)} ${num(point.y)}`)
      .join('');
  }

  /** 一条绳子的全部图元（不含外层 <g>）；拖动时整组替换即可 */
  function ropeChildren(rope, from, to, centerOverride) {
    const width = Math.max(1, Number(rope.width) || 5);
    const parts = [];
    const center = centerOverride ?? ropeCurve(from, to, curveConfigFor(rope.style));

    /*
     * 端头箭头：先按箭头长度把线身裁短一截，箭头画在端点上，
     * 这样线头不会从空心箭头里穿出来。
     */
    const headType = ROPE_ENDS.includes(rope.head) ? rope.head : 'none';
    const tailType = ROPE_ENDS.includes(rope.tail) ? rope.tail : 'none';
    const arrowSize = arrowLength(width);
    const body = trimCenter(
      center,
      headType === 'none' ? 0 : arrowSize * 0.85,
      tailType === 'none' ? 0 : arrowSize * 0.85,
    );
    const finish = (styleParts) => {
      const all = parts.concat(styleParts);
      if (headType !== 'none') {
        all.push(...arrowParts(rope, center, width, headType, true));
      }
      if (tailType !== 'none') {
        all.push(...arrowParts(rope, center, width, tailType, false));
      }
      return all;
    };
    const centerPath = polylinePath(body);

    // 影子：同一根线偏移一点、画得粗一点。锁链的环之间有缝，垫一条实线会露出来
    const shadowOn = curveConfigFor(rope.style).shadow !== false;
    if (rope.style !== 'chain' && shadowOn) {
      parts.push(
        svgNode('path', {
          d: centerPath,
          fill: 'none',
          stroke: 'rgba(0, 0, 0, 0.22)',
          'stroke-width': width * 1.4,
          'stroke-linecap': 'round',
          transform: 'translate(2 3)',
        }),
      );
    }

    // 命中区：透明的粗描边，绳子里只有它会响应指针事件
    parts.push(
      svgNode('path', {
        d: centerPath,
        class: 'rope__hit',
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': width + 14,
        'stroke-linecap': 'round',
        'pointer-events': 'stroke',
      }),
    );

    if (rope.style === 'chain') {
      return finish(chainParts(rope, body, width, shadowOn));
    }

    if (rope.style === 'ribbon') {
      return finish(ribbonParts(rope, body, width));
    }

    if (rope.style === 'cable') {
      return finish(cableParts(rope, body, width));
    }

    if (rope.style === 'twisted') {
      return finish(twistedParts(rope, body, width));
    }

    if (rope.style === 'tape') {
      return finish(tapeParts(rope, body, width));
    }

    if (rope.style.startsWith('duo') || rope.style === 'line' || rope.style === 'dash' || rope.style === 'double') {
      return finish(simpleLineParts(rope, body, width));
    }

    // 编织麻绳：之字形折线，奇偶段交替用主色 / 辅色
    const verts = ropeZigzag(body, width);
    const even = [];
    const odd = [];
    for (let i = 0; i < verts.length - 1; i += 1) {
      const seg = `M${num(verts[i].x)} ${num(verts[i].y)}L${num(verts[i + 1].x)} ${num(verts[i + 1].y)}`;
      (i % 2 === 0 ? even : odd).push(seg);
    }

    // 描边比振幅宽很多：整体是一根圆柱，边缘只留两股绳交替的轻微起伏
    const strokeWidth = Math.max(1, width * 0.8);

    // 毛糙度：用 feTurbulence 位移把两股绳的边揉毛（只在编织麻绳上）
    const rough = Math.max(0, Math.min(100, Number(ROPE.braid.rough) || 0));
    const strands = svgNode('g', {});

    if (rough > 0) {
      const filterId = `rope-rough-${String(rope.id).replace(/[^\w-]/g, '')}`;
      const defs = svgNode('defs', {});
      const filter = svgNode('filter', {
        id: filterId,
        x: '-20%',
        y: '-20%',
        width: '140%',
        height: '140%',
      });
      filter.appendChild(
        svgNode('feTurbulence', {
          type: 'fractalNoise',
          baseFrequency: '0.9',
          numOctaves: '2',
          seed: '7',
          result: 'noise',
        }),
      );
      filter.appendChild(
        svgNode('feDisplacementMap', {
          in: 'SourceGraphic',
          in2: 'noise',
          scale: String(Math.round((rough / 100) * width * 1.4 * 100) / 100),
          xChannelSelector: 'R',
          yChannelSelector: 'G',
        }),
      );
      defs.appendChild(filter);
      parts.push(defs);
      strands.setAttribute('filter', `url(#${filterId})`);
    }

    strands.appendChild(
      svgNode('path', {
        d: odd.join(''),
        fill: 'none',
        stroke: rope.accent,
        'stroke-width': strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    strands.appendChild(
      svgNode('path', {
        d: even.join(''),
        fill: 'none',
        stroke: rope.color,
        'stroke-width': strokeWidth,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    parts.push(strands);

    // 上沿高光：让绳股看起来是圆的而不是扁带
    parts.push(
      svgNode('path', {
        d: centerPath,
        fill: 'none',
        stroke: 'rgba(255, 255, 255, 0.2)',
        'stroke-width': Math.max(1, width * 0.16),
        'stroke-linecap': 'round',
        transform: `translate(0 ${num(-width * 0.2)})`,
      }),
    );

    return finish([]);
  }

  /** 两个颜色按比例混合（用于条带的明暗分段） */
  function mixHex(color, target, amount) {
    const parse = (value) => {
      const match = /^#?([0-9a-f]{6})$/i.exec(String(value));
      if (!match) {
        return [128, 128, 128];
      }
      const int = parseInt(match[1], 16);
      return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
    };

    const from = parse(color);
    const to = parse(target);
    const k = Math.max(0, Math.min(1, amount));
    const r = Math.round(from[0] + (to[0] - from[0]) * k);
    const g = Math.round(from[1] + (to[1] - from[1]) * k);
    const b = Math.round(from[2] + (to[2] - from[2]) * k);
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }

  /**
   * 条带：一层光滑的薄带 + 两条窄边（辅色）+ 随扭转摆动的高光。
   * 带的宽度沿长度轻微变化，看起来像被拧过一个角度。
   */
  function ribbonParts(rope, center, width) {
    const parts = [];
    const count = center.length;
    if (count < 2) {
      return parts;
    }

    const gloss = Math.max(0, Math.min(100, Number(ROPE.ribbon.gloss) || 0)) / 100;
    // 扭转幅度：0 = 平直的一条，1 = 收窄到 0.4 倍宽
    const twist = Math.max(0, Math.min(100, Number(ROPE.ribbon.twist) || 0)) / 100;
    const drop = 0.6 * twist;

    let total = 0;
    for (let i = 1; i < count; i += 1) {
      total += Math.hypot(center[i].x - center[i - 1].x, center[i].y - center[i - 1].y);
    }
    // 扭转次数跟着长度走：太长会糊，太短看不出
    const turns = Math.max(1, Math.round(total / 200));

    const left = [];
    const right = [];
    const glint = [];

    for (let i = 0; i < count; i += 1) {
      const prev = center[Math.max(0, i - 1)];
      const next = center[Math.min(count - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;

      const s = i / (count - 1);
      const phase = s * Math.PI * 2 * turns;
      // 扭转：这个位置带子收窄或放回，两侧边缘因此有宽窄变化
      const half = (width / 2) * (1 - drop + drop * Math.cos(phase));

      left.push({ x: center[i].x + nx * half, y: center[i].y + ny * half });
      right.push({ x: center[i].x - nx * half, y: center[i].y - ny * half });
      // 高光跟着扭转在两侧之间摆动；扭转关掉时光滑地走在中间
      const offset = half * 0.55 * Math.cos(phase) * twist;
      glint.push({ x: center[i].x + nx * offset, y: center[i].y + ny * offset });
    }

    /*
     * 带身：切成若干段，每段按扭转相位给不同亮度。
     * 只有「宽窄变化」看起来只是细了一点；只有明暗交替才读得出"带子被拧了一个角度"。
     */
    const segmentCount = Math.max(6, Math.min(20, Math.round((count - 1) / 4)));
    const span = Math.max(1, Math.floor((count - 1) / segmentCount));

    for (let start = 0; start < count - 1; start += span) {
      const end = Math.min(count - 1, start + span);
      const mid = (start + end) / 2 / (count - 1);
      const phase = mid * Math.PI * 2 * turns;
      const shade = 0.5 + 0.5 * Math.cos(phase); // 1 = 正对光，0 = 侧棱
      // 明暗强度也跟着扭转幅度走：扭转 0 时是一条纯色平带
      const strength = Math.abs(shade - 0.5) * 2 * twist;

      const fill =
        shade >= 0.5
          ? mixHex(rope.color, '#ffffff', strength * 0.275)
          : mixHex(rope.color, '#000000', strength * 0.3);

      parts.push(
        svgNode('path', {
          d:
            `M${num(left[start].x)} ${num(left[start].y)}` +
            `L${num(left[end].x)} ${num(left[end].y)}` +
            `L${num(right[end].x)} ${num(right[end].y)}` +
            `L${num(right[start].x)} ${num(right[start].y)}Z`,
          fill,
          stroke: fill,
          'stroke-width': 0.6,
        }),
      );
    }

    // 两端收圆，避免出现齐口的硬边
    for (const point of [center[0], center[count - 1]]) {
      parts.push(
        svgNode('circle', {
          cx: num(point.x),
          cy: num(point.y),
          r: num(width * 0.36),
          fill: rope.color,
        }),
      );
    }

    // 两侧窄边：条带的双色就体现在这里，辅色只占边缘一窄条
    const edgeWidth = Math.max(1, width * 0.2);
    for (const edge of [left, right]) {
      parts.push(
        svgNode('path', {
          d: polylinePath(edge),
          fill: 'none',
          stroke: rope.accent,
          'stroke-width': edgeWidth,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      );
    }

    // 光泽度：贴着一侧打的高光
    if (gloss > 0) {
      parts.push(
        svgNode('path', {
          d: polylinePath(glint),
          fill: 'none',
          stroke: '#ffffff',
          'stroke-width': Math.max(1, width * 0.16),
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
          opacity: num(gloss * 0.55),
        }),
      );
    }

    return parts;
  }

  /** 沿折线按弧长取点，附带切线角度（度） */
  function pointAlong(points, distances, distance) {
    const total = distances[distances.length - 1] || 0;
    const d = Math.max(0, Math.min(total, distance));

    let i = 1;
    while (i < distances.length - 1 && distances[i] < d) {
      i += 1;
    }

    const prev = points[i - 1];
    const next = points[i];
    const span = Math.max(1e-6, distances[i] - distances[i - 1]);
    const t = (d - distances[i - 1]) / span;

    return {
      x: prev.x + (next.x - prev.x) * t,
      y: prev.y + (next.y - prev.y) * t,
      angle: (Math.atan2(next.y - prev.y, next.x - prev.x) * 180) / Math.PI,
    };
  }

  /**
   * 锁链：一串交替主色 / 辅色的椭圆环。
   * 环之间略有重叠，相邻环一大一小，看起来才是环环相扣。
   */
  /** 沿中心线取法线与弧长（三个新样式共用） */
  function ropeFrame(center) {
    const count = center.length;
    const normals = [];
    const dist = [0];
    let total = 0;
    for (let i = 0; i < count; i += 1) {
      const prev = center[Math.max(0, i - 1)];
      const next = center[Math.min(count - 1, i + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      normals.push({ x: -ty / len, y: tx / len });
      if (i > 0) {
        total += Math.hypot(center[i].x - center[i - 1].x, center[i].y - center[i - 1].y);
        dist.push(total);
      }
    }
    return { normals, dist, total: total || 1 };
  }

  /** 线缆：圆柱体——本体 + 下缘暗边 + 上部亮面 + 一条高光 + 辅色走线 */
  function cableParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const d = polylinePath(center);
    const gloss = Math.max(0, Math.min(100, Number(ROPE.cable.gloss) || 0)) / 100;

    const stroke = (color, w, transform, opacity) =>
      svgNode('path', {
        d,
        fill: 'none',
        stroke: color,
        'stroke-width': w,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        ...(transform ? { transform } : {}),
        ...(opacity === undefined ? {} : { opacity: String(opacity) }),
      });

    // 圆柱本体
    parts.push(stroke(rope.color, width));
    // 下缘暗边：往右下偏，制造厚度
    parts.push(
      stroke(
        `rgba(0, 0, 0, ${(0.2 + gloss * 0.2).toFixed(2)})`,
        width * 0.55,
        `translate(${(width * 0.16).toFixed(2)} ${(width * 0.22).toFixed(2)})`,
      ),
    );
    // 上部亮面
    parts.push(
      stroke(
        `rgba(255, 255, 255, ${(0.18 + gloss * 0.32).toFixed(2)})`,
        width * 0.48,
        `translate(${(-width * 0.12).toFixed(2)} ${(-width * 0.2).toFixed(2)})`,
      ),
    );
    // 高光细线（塑料外皮的那条反光）
    parts.push(
      stroke(
        `rgba(255, 255, 255, ${(0.3 + gloss * 0.5).toFixed(2)})`,
        Math.max(0.6, width * 0.12),
        `translate(${(-width * 0.16).toFixed(2)} ${(-width * 0.3).toFixed(2)})`,
      ),
    );
    // 辅色走线，贴着下半侧
    parts.push(
      stroke(rope.accent, Math.max(0.8, width * 0.14), `translate(0 ${(width * 0.1).toFixed(2)})`, 0.95),
    );
    return parts;
  }

  /** 双绞线：两股线交缠，外面罩一层半透明护套 */
  function twistedParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const d = polylinePath(center);
    const pitch = Math.max(0, Math.min(100, Number(ROPE.twisted.pitch) || 0)) / 100;
    const frame = ropeFrame(center);
    // 缠得紧一点：同样长度下圈数更多
    const turns = Math.max(2, (frame.total / 170) * (0.9 + pitch * 2.8));
    const amp = width * 0.3;
    const strandWidth = Math.max(1, width * 0.34);

    const strandA = [];
    const strandB = [];
    for (let i = 0; i < center.length; i += 1) {
      const n = frame.normals[i];
      const phase = (frame.dist[i] / frame.total) * Math.PI * 2 * turns;
      const offset = Math.sin(phase) * amp;
      strandA.push({ x: center[i].x + n.x * offset, y: center[i].y + n.y * offset });
      strandB.push({ x: center[i].x - n.x * offset, y: center[i].y - n.y * offset });
    }

    const strokeOf = (points, color, w) =>
      svgNode('path', {
        d: polylinePath(points),
        fill: 'none',
        stroke: color,
        'stroke-width': w,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      });

    /*
     * 分段交替绘制：每段里"后画的那股"显在上面。
     * 段与段之间交换上下顺序，看上去才是互相缠绕，
     * 而不是一条永远压着另一条。
     */
    const segments = Math.max(4, Math.round(turns * 2));
    for (let seg = 0; seg < segments; seg += 1) {
      const start = Math.floor(((center.length - 1) * seg) / segments);
      const end = Math.min(
        center.length,
        Math.floor(((center.length - 1) * (seg + 1)) / segments) + 2,
      );
      // 颜色是固定的：A 永远是主色、B 永远是辅色；
      // 只有「谁后画」在交替，这样上层在换，但每根线自身不是拼接的
      if (seg % 2 === 0) {
        parts.push(strokeOf(strandA.slice(start, end), rope.color, strandWidth));
        parts.push(strokeOf(strandB.slice(start, end), rope.accent, strandWidth));
      } else {
        parts.push(strokeOf(strandB.slice(start, end), rope.accent, strandWidth));
        parts.push(strokeOf(strandA.slice(start, end), rope.color, strandWidth));
      }
    }

    // 护套叠在线的外面：暗边 + 半透明管壁 + 一条高光
    parts.push(
      svgNode('path', {
        d,
        fill: 'none',
        stroke: 'rgba(16, 20, 28, 0.18)',
        'stroke-width': width,
        'stroke-linecap': 'round',
      }),
    );
    parts.push(
      svgNode('path', {
        d,
        fill: 'none',
        stroke: 'rgba(255, 255, 255, 0.13)',
        'stroke-width': width * 0.82,
        'stroke-linecap': 'round',
      }),
    );
    parts.push(
      svgNode('path', {
        d,
        fill: 'none',
        stroke: 'rgba(255, 255, 255, 0.3)',
        'stroke-width': Math.max(0.6, width * 0.11),
        'stroke-linecap': 'round',
        transform: `translate(0 ${(-width * 0.28).toFixed(2)})`,
      }),
    );
    return parts;
  }

  /** 彩带：金属光泽的宽条 + 细碎反光 + 辅色带缠绕 */
  function tapeParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const gloss = Math.max(0, Math.min(100, Number(ROPE.tape.gloss) || 0)) / 100;
    const frame = ropeFrame(center);
    const half = width / 2;

    const left = [];
    const right = [];
    for (let i = 0; i < center.length; i += 1) {
      const n = frame.normals[i];
      left.push({ x: center[i].x + n.x * half, y: center[i].y + n.y * half });
      right.push({ x: center[i].x - n.x * half, y: center[i].y - n.y * half });
    }
    // 左边界正向 + 右边界反向，闭合才是一条带子（正向拼会自交成一个弓形）
    const band =
      polylinePath(left) +
      polylinePath(right.slice().reverse()).replace(/^M/, 'L') +
      'Z';

    parts.push(svgNode('path', { d: band, fill: rope.color, stroke: 'none' }));

    // 上下边缘各压一条暗边，带子才有厚度
    parts.push(
      svgNode('path', {
        d: polylinePath(left),
        fill: 'none',
        stroke: 'rgba(0, 0, 0, 0.22)',
        'stroke-width': Math.max(0.6, width * 0.08),
        'stroke-linecap': 'round',
      }),
    );
    parts.push(
      svgNode('path', {
        d: polylinePath(right),
        fill: 'none',
        stroke: 'rgba(0, 0, 0, 0.18)',
        'stroke-width': Math.max(0.6, width * 0.08),
        'stroke-linecap': 'round',
      }),
    );

    /*
     * 细碎反光：一小片一小片的四边形碎屑（金箔那种）。
     * 亮片用白色低透明度，暗片用黑色，交错分布；
     * 位置用下标做伪随机，保证每次渲染都落在同一处。
     */
    const flakes = Math.max(10, Math.round(center.length / 3));
    for (let k = 0; k < flakes; k += 1) {
      const i = Math.floor(((k + 0.5) / flakes) * (center.length - 1));
      const n = frame.normals[i];
      const t = { x: -n.y, y: n.x };
      const noise = Math.abs(Math.sin(i * 12.9898 + k * 78.233));
      const noise2 = Math.abs(Math.sin(i * 45.11 + k * 13.7));

      const along = (noise2 - 0.5) * width * 0.9;
      const across = (noise - 0.5) * half * 1.1;
      const base = {
        x: center[i].x + n.x * across + t.x * along,
        y: center[i].y + n.y * across + t.y * along,
      };
      const size = width * (0.16 + noise2 * 0.2);

      const quad = [
        { x: base.x - t.x * size * 0.75 - n.x * size * 0.4, y: base.y - t.y * size * 0.75 - n.y * size * 0.4 },
        { x: base.x + t.x * size * 0.9 - n.x * size * 0.3, y: base.y + t.y * size * 0.9 - n.y * size * 0.3 },
        { x: base.x + t.x * size * 0.55 + n.x * size * 0.42, y: base.y + t.y * size * 0.55 + n.y * size * 0.42 },
        { x: base.x - t.x * size * 0.6 + n.x * size * 0.36, y: base.y - t.y * size * 0.6 + n.y * size * 0.36 },
      ];
      const points = quad.map((point) => `${num(point.x)} ${num(point.y)}`).join('L');
      const bright = noise > 0.35;
      parts.push(
        svgNode('path', {
          d: `M${points}Z`,
          fill: bright
            ? `rgba(255, 255, 255, ${(0.12 + gloss * 0.5 * noise).toFixed(2)})`
            : `rgba(0, 0, 0, ${(0.1 + 0.14 * noise).toFixed(2)})`,
          stroke: 'none',
        }),
      );
    }

    // 辅色缠绕：沿带子走一条正弦曲线
    const turns = Math.max(1, frame.total / 90);
    const wrap = [];
    for (let i = 0; i < center.length; i += 1) {
      const n = frame.normals[i];
      const phase = (frame.dist[i] / frame.total) * Math.PI * 2 * turns;
      const offset = Math.cos(phase) * half * 0.92;
      wrap.push({ x: center[i].x + n.x * offset, y: center[i].y + n.y * offset });
    }
    parts.push(
      svgNode('path', {
        d: polylinePath(wrap),
        fill: 'none',
        stroke: rope.accent,
        'stroke-width': Math.max(0.8, width * 0.17),
        'stroke-linecap': 'round',
        opacity: '0.92',
      }),
    );
    return parts;
  }

  /**
   * 七种简单线：
   *   单色族（line / dash / double）直接用描边，虚线用 stroke-dasharray；
   *   双色族（duoXxx）沿曲线切段，一段段填色，才做得出"平行四边形"的倾斜。
   */
  function simpleLineParts(rope, center, width) {
    const parts = [];
    if (center.length < 2) {
      return parts;
    }
    const style = rope.style;
    const duo = style.startsWith('duo');
    const dashed = style === 'dash' || style === 'duoDash' || style === 'duoDoubleDash';
    const double = style === 'double' || style === 'duoDouble' || style === 'duoDoubleDash';
    const frame = ropeFrame(center);

    const offsetPoints = (offset) =>
      center.map((point, index) => ({
        x: point.x + frame.normals[index].x * offset,
        y: point.y + frame.normals[index].y * offset,
      }));

    if (!duo) {
      const dash = Math.max(0, Math.min(100, Number(ROPE.line.dash) || 0)) / 100;
      const dashLength = 4 + dash * 42;
      const dashArray = dashed ? `${num(dashLength)} ${num(dashLength * 0.8)}` : '';
      const strokeWidth = double ? Math.max(1, width * 0.3) : width;
      const offsets = double ? [width * 0.26, -width * 0.26] : [0];

      for (const offset of offsets) {
        parts.push(
          svgNode('path', {
            d: polylinePath(offsetPoints(offset)),
            fill: 'none',
            stroke: rope.color,
            'stroke-width': strokeWidth,
            // 虚线用平头：圆头会让每段看起来像胶囊
            'stroke-linecap': dashed ? 'butt' : 'round',
            ...(dashArray ? { 'stroke-dasharray': dashArray } : {}),
          }),
        );
      }
      return parts;
    }

    // 双色族：按弧长切成等长的段，交替填主色 / 辅色
    const periodRaw = Math.max(0, Math.min(100, Number(ROPE.duo.period) || 0)) / 100;
    const slantRaw = Math.max(0, Math.min(100, Number(ROPE.duo.slant) || 0)) / 100;
    const segmentLength = 12 + periodRaw * 76;
    const count = Math.max(2, Math.round(frame.total / segmentLength));
    const slash = slantRaw * width * 1.1;
    const dash = Math.max(0, Math.min(100, Number(ROPE.line.dash) || 0)) / 100;
    const fillRatio = 0.4 + dash * 0.5;

    const rows = double ? [width * 0.3, -width * 0.3] : [0];
    const halfWidth = double ? width * 0.16 : width / 2;

    for (const rowOffset of rows) {
      for (let index = 0; index < count; index += 1) {
        const from = Math.round((index / count) * (center.length - 1));
        const to = Math.round(((index + 1) / count) * (center.length - 1));
        if (to <= from) {
          continue;
        }
        const end = dashed ? from + Math.max(1, Math.round((to - from) * fillRatio)) : to;
        const clampedEnd = Math.min(end, to);

        const base = (pointIndex) => ({
          x: center[pointIndex].x + frame.normals[pointIndex].x * rowOffset,
          y: center[pointIndex].y + frame.normals[pointIndex].y * rowOffset,
        });
        const start = base(from);
        const stop = base(clampedEnd);
        const n0 = frame.normals[from];
        const n1 = frame.normals[clampedEnd];
        const t0 = { x: -n0.y, y: n0.x };
        const t1 = { x: -n1.y, y: n1.x };
        /*
         * 斜截面：每条切分边的"上角前移、下角后移"，切分线就不再垂直于绳子。
         * 起边与终边用同样的斜法，相邻两段共用同一条切口，拼起来无缝。
         */
        const quad = [
          { x: start.x + n0.x * halfWidth + t0.x * slash, y: start.y + n0.y * halfWidth + t0.y * slash },
          { x: start.x - n0.x * halfWidth - t0.x * slash, y: start.y - n0.y * halfWidth - t0.y * slash },
          { x: stop.x - n1.x * halfWidth - t1.x * slash, y: stop.y - n1.y * halfWidth - t1.y * slash },
          { x: stop.x + n1.x * halfWidth + t1.x * slash, y: stop.y + n1.y * halfWidth + t1.y * slash },
        ];

        parts.push(
          svgNode('path', {
            d: `M${quad.map((point) => `${num(point.x)} ${num(point.y)}`).join('L')}Z`,
            fill: index % 2 === 0 ? rope.color : rope.accent,
            stroke: 'none',
          }),
        );
      }
    }
    return parts;
  }

  /** 箭头长度：跟随绳子粗细，细绳也不会缩成一粒 */
  function arrowLength(width) {
    return Math.max(width * 2.4, width + 10);
  }

  /** 按长度裁掉折线两端（0 表示不裁），用于给箭头让位 */
  function trimCenter(center, headLength, tailLength) {
    const trim = (points, length, fromStart) => {
      let remaining = length;
      const out = points.slice();
      while (remaining > 0.01 && out.length > 2) {
        const a = fromStart ? out[0] : out[out.length - 1];
        const b = fromStart ? out[1] : out[out.length - 2];
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        if (remaining >= d) {
          remaining -= d;
          if (fromStart) {
            out.shift();
          } else {
            out.pop();
          }
        } else {
          const t = remaining / d;
          const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          if (fromStart) {
            out[0] = point;
          } else {
            out[out.length - 1] = point;
          }
          remaining = 0;
        }
      }
      return out;
    };

    let points = center;
    if (headLength > 0) {
      points = trim(points, headLength, true);
    }
    if (tailLength > 0) {
      points = trim(points, tailLength, false);
    }
    return points;
  }

  /**
   * 绳子端头的箭头：尖端点落在锚点上，形状朝绳内展开。
   * chevron 系列是描边的折线，其余是闭合多边形（空心/实心）。
   */
  function arrowParts(rope, center, width, type, atStart) {
    if (center.length < 2) {
      return [];
    }

    const tip = atStart ? center[0] : center[center.length - 1];
    const before = atStart ? center[1] : center[center.length - 2];
    const dx = tip.x - before.x;
    const dy = tip.y - before.y;
    const len = Math.hypot(dx, dy) || 1;
    const dir = { x: dx / len, y: dy / len };
    const normal = { x: -dir.y, y: dir.x };

    const size = arrowLength(width);
    // 半宽至少是绳子的半粗，箭头不会比绳子还窄
    const half = Math.max(size * 0.5, width * 0.95);
    // 折线箭头的笔画也不比绳子细
    const strokeWidth = Math.max(1.5, width);

    const at = (along, across) => ({
      x: tip.x - dir.x * along + normal.x * across,
      y: tip.y - dir.y * along + normal.y * across,
    });

    if (type === 'chevron' || type === 'chevronIn') {
      const points =
        type === 'chevron'
          ? [at(size, half), at(0, 0), at(size, -half)]
          : [at(0, half), at(size, 0), at(0, -half)];
      return [
        svgNode('path', {
          d: points.map((point) => `${num(point.x)} ${num(point.y)}`).join('L').replace(/^/, 'M'),
          fill: 'none',
          stroke: rope.color,
          'stroke-width': strokeWidth,
          'stroke-linecap': 'round',
          'stroke-linejoin': 'round',
        }),
      ];
    }

    const filled = type === 'triangleFill' || type === 'diamondFill';
    const points =
      type === 'triangle' || type === 'triangleFill'
        ? [at(0, 0), at(size, half), at(size, -half)]
        : [at(0, 0), at(size * 0.5, half * 0.9), at(size, 0), at(size * 0.5, -half * 0.9)];

    return [
      svgNode('path', {
        d: `M${points.map((point) => `${num(point.x)} ${num(point.y)}`).join('L')}Z`,
        fill: filled ? rope.color : 'none',
        stroke: filled ? 'none' : rope.color,
        'stroke-width': filled ? 0 : Math.max(1.2, width * 0.7),
        'stroke-linejoin': 'round',
      }),
    ];
  }

  function chainParts(rope, center, width, shadowOn) {
    const parts = [];
    const count = center.length;
    if (count < 2) {
      return parts;
    }

    const distances = [0];
    for (let i = 1; i < count; i += 1) {
      distances.push(
        distances[i - 1] + Math.hypot(center[i].x - center[i - 1].x, center[i].y - center[i - 1].y),
      );
    }

    const total = distances[count - 1];
    if (!(total > 0.5)) {
      return parts;
    }

    const linkLength = Math.max(6, width * 2.2);
    const step = Math.max(4, linkLength * 0.62);
    const strokeWidth = Math.max(1, width * 0.3);

    // 环心位置：两端各留半个环长，中间均分
    const positions = [];
    if (total <= linkLength) {
      positions.push(total / 2);
    } else {
      const span = total - linkLength;
      const links = Math.max(1, Math.round(span / step) + 1);
      for (let i = 0; i < links; i += 1) {
        positions.push(linkLength / 2 + (links === 1 ? 0 : (span * i) / (links - 1)));
      }
    }

    positions.forEach((distance, index) => {
      const at = pointAlong(center, distances, distance);
      const even = index % 2 === 0;

      parts.push(
        svgNode('ellipse', {
          cx: num(at.x),
          cy: num(at.y),
          rx: num((linkLength / 2) * (even ? 1 : 0.8)),
          ry: num(width / 2),
          fill: 'none',
          stroke: even ? rope.color : rope.accent,
          'stroke-width': num(strokeWidth),
          // 环要顺着绳子方向躺下
          transform: `rotate(${num(at.angle)} ${num(at.x)} ${num(at.y)})`,
        }),
      );
    });

    if (!shadowOn) {
      return parts;
    }

    /*
     * 锁链的环之间有缝：垫一条实线影子会从缝里露出来，所以用 feDropShadow
     * 按环的轮廓投影，缝隙自然透光。
     */
    const filterId = `chain-shadow-${String(rope.id).replace(/[^\w-]/g, '')}`;
    const defs = svgNode('defs', {});
    const filter = svgNode('filter', {
      id: filterId,
      x: '-20%',
      y: '-20%',
      width: '140%',
      height: '140%',
    });
    filter.appendChild(
      svgNode('feDropShadow', {
        dx: '2',
        dy: '3',
        stdDeviation: '1.4',
        'flood-color': '#000',
        'flood-opacity': '0.35',
      }),
    );
    defs.appendChild(filter);

    const group = svgNode('g', { filter: `url(#${filterId})` });
    group.replaceChildren(...parts);

    return [defs, group];
  }

  /** 一条绳子的包围盒（含描边和投影的余量） */
  function ropeBox(rope, from, to, centerOverride) {
    const width = Math.max(1, Number(rope.width) || 5);
    const pad = width * 1.8 + 10;
    const center = centerOverride ?? ropeCurve(from, to, curveConfigFor(rope.style));

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of center) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }

    return {
      x: minX - pad,
      y: minY - pad,
      w: Math.max(1, maxX - minX + pad * 2),
      h: Math.max(1, maxY - minY + pad * 2),
    };
  }

  /**
   * 便签外壳：class 列表 + 位置 + 倾斜 + 光圈层 + 抓取点 + 文本容器。
   * 内容由调用方填（画板塞 markdown/表格/图片，面板塞示例内容）。
   *
   * options: { style, kind, tilt, paperColor, extraClass, motionLevel }
   * 返回 { el, text }
   */
  function buildNoteShell(note, options) {
    const style = options.style;
    const kind = options.kind ?? 'text';
    const isTable = kind === 'table';
    const isPhoto = kind === 'photo';

    const el = document.createElement('div');
    el.className =
      `note note--${note.color} ${options.extraClass ?? ''}` +
      (isTable ? ' note--table' : '') +
      (isPhoto ? ' note--photo' : '') +
      (note.tint ? ' note--custom' : '') +
      (kind === 'shader' ? ' note--shader' : '') +
      (kind === 'todo' ? ' note--todo' : '') +
      (kind === 'annotation' ? ' note--annotation' : '') +
      ` note--paper-${style.paper}` +
      ` note--pin-${style.pin}` +
      ` note--pos-${style.pos}` +
      ` note--shadow-${style.shadow}` +
      ` note--rotate-${style.rotate}` +
      ` note--press-${style.press}` +
      ` note--font-${style.font}`;
    el.className = el.className.replace(/\s+/g, ' ').trim();

    if (Number.isFinite(note.x)) {
      el.style.left = `${note.x}px`;
    }
    if (Number.isFinite(note.y)) {
      el.style.top = `${note.y}px`;
    }
    // 表格宽度由内容决定；图片便签按「倍数」算宽（x1 = 普通便签宽度）
    if (!isTable && !isPhoto && Number.isFinite(note.w)) {
      el.style.width = `${note.w}px`;
    }
    if (isPhoto) {
      const scale = Number(note.image?.scale);
      const base = 220 * (Number.isFinite(scale) && scale > 0 ? scale : 1);
      // 「x1」是上限而不是定值：图片本身比它窄时，便签跟着图片收窄，不留白边
      const natural = Number(note.image?.width);
      const width = Math.round(
        Number.isFinite(natural) && natural > 0 ? Math.min(base, natural) : base,
      );
      el.style.width = `${width}px`;
      // CSS 里有个全局的照片上限，按倍数放大时要一起放开
      el.style.maxWidth = `${width}px`;
    }
    if (note.id) {
      el.dataset.id = note.id;
    }
    if (note.tint) {
      el.style.setProperty('--note-tint', note.tint);
    }
    if (Number.isFinite(options.tilt)) {
      el.style.setProperty('--note-tilt', `${options.tilt.toFixed(2)}deg`);
      el.dataset.tilt = options.tilt.toFixed(2);
    }
    if (options.paperColor) {
      el.style.setProperty('--note-paper-color', options.paperColor);
    }

    const ring = document.createElement('span');
    ring.className = 'note__ring';

    const grip = document.createElement('span');
    grip.className = 'note__grip';

    const text = document.createElement('span');
    text.className = 'note__text';

    el.appendChild(ring);
    el.appendChild(grip);
    el.appendChild(text);

    if (options.motionLevel === 'extreme') {
      const billow = document.createElement('span');
      billow.className = 'note__billow';
      el.appendChild(billow);
    }

    return { el, text };
  }

  /** 手绘圈的路径：按 id 做伪随机抖动，同一条便签形状固定 */
  function sketchPath(width, height, seed) {
    const key = String(seed ?? '');
    const noise = (index) => {
      const value = Math.sin((key.length + 1) * 12.9898 + index * 78.233) * 43758.5453;
      return (value - Math.floor(value) - 0.5) * 5;
    };
    const pad = 5;
    const x0 = -pad;
    const y0 = -pad;
    const x1 = width + pad;
    const y1 = height + pad;
    const n = (index) => num(noise(index));

    return [
      `M${num(x1 - 12 + noise(0))} ${n(1) + y0 + 14}`,
      `Q${num(x1 + 2 + noise(2))} ${num(y0 - 2 + noise(3))} ${num(x1 - 18 + noise(4))} ${num(y0)}`,
      `L${num(x0 + 20 + noise(5))} ${num(y0 + noise(6))}`,
      `Q${num(x0 - 3 + noise(7))} ${num(y0 + 1 + noise(8))} ${num(x0)} ${num(y0 + 22 + noise(9))}`,
      `L${num(x0 + noise(10))} ${num(y1 - 24 + noise(11))}`,
      `Q${num(x0 - 2 + noise(12))} ${num(y1 + 2 + noise(13))} ${num(x0 + 22 + noise(14))} ${num(y1)}`,
      `L${num(x1 - 20 + noise(15))} ${num(y1 + noise(16))}`,
      `Q${num(x1 + 3 + noise(17))} ${num(y1 - 1 + noise(18))} ${num(x1)} ${num(y1 - 22 + noise(19))}`,
      `L${num(x1 + noise(20))} ${num(y0 + 18 + noise(21))}`,
    ].join('');
  }

  function buildSketchOverlay(width, height, seed) {
    const box = 12;
    const svg = svgNode('svg', {
      class: 'note__sketch',
      viewBox: `${num(-box)} ${num(-box)} ${num(width + box * 2)} ${num(height + box * 2)}`,
      width: String(width + box * 2),
      height: String(height + box * 2),
      style: `left: ${num(-box)}px; top: ${num(-box)}px; width: ${num(width + box * 2)}px; height: ${num(height + box * 2)}px;`,
      'aria-hidden': 'true',
    });
    svg.appendChild(
      svgNode('path', {
        d: sketchPath(width, height, seed),
        pathLength: '100',
        fill: 'none',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      }),
    );
    return svg;
  }

  function buildFlowOverlay(width, height) {
    const box = 12;
    const svg = svgNode('svg', {
      class: 'note__flow',
      viewBox: `${num(-box)} ${num(-box)} ${num(width + box * 2)} ${num(height + box * 2)}`,
      width: String(width + box * 2),
      height: String(height + box * 2),
      style: `left: ${num(-box)}px; top: ${num(-box)}px; width: ${num(width + box * 2)}px; height: ${num(height + box * 2)}px;`,
      'aria-hidden': 'true',
    });
    svg.appendChild(
      svgNode('rect', {
        x: '0',
        y: '0',
        width: String(num(width)),
        height: String(num(height)),
        rx: '6',
        ry: '6',
        pathLength: '100',
        fill: 'none',
      }),
    );
    return svg;
  }

  function buildFocusOverlay(width, height) {
    const pad = 26;
    const boxW = width + pad * 2;
    const boxH = height + pad * 2;
    const svg = svgNode('svg', {
      class: 'note__focus',
      viewBox: `${num(-pad)} ${num(-pad)} ${num(boxW)} ${num(boxH)}`,
      width: String(boxW),
      height: String(boxH),
      style: `left: ${num(-pad)}px; top: ${num(-pad)}px; width: ${num(boxW)}px; height: ${num(boxH)}px;`,
      'aria-hidden': 'true',
    });

    const cx = width / 2;
    const cy = height / 2;
    const rx = width / 2 + 10;
    const ry = height / 2 + 10;
    const count = 10;

    for (let index = 0; index < count; index += 1) {
      const angle = (index / count) * Math.PI * 2 - Math.PI / 2;
      const px = cx + Math.cos(angle) * rx;
      const py = cy + Math.sin(angle) * ry;
      const heading = angle + Math.PI;
      const size = 6 + (index % 3) * 2.5;
      const half = size * 0.55;

      // 外层只管摆位置与朝向，内层挂动画（CSS transform 会覆盖 transform 属性）
      const placed = svgNode('g', {
        transform: `translate(${num(px)} ${num(py)}) rotate(${num((heading * 180) / Math.PI)})`,
      });
      const arrow = svgNode('g', { class: 'note__focus-arrow' });
      arrow.appendChild(
        svgNode('path', {
          d: `M${num(-size * 0.6)} ${num(-half)}L${num(size * 0.6)} 0L${num(-size * 0.6)} ${num(half)}`,
          fill: 'none',
        }),
      );
      placed.appendChild(arrow);
      svg.appendChild(placed);
    }

    return svg;
  }

  window.NcNoteRender = {
    svgNode,
    num,
    polylinePath,
    ropeCurve,
    ropeZigzag,
    ropeChildren,
    ropeBox,
    curveConfigFor,
    sagShape,
    mixHex,
    ropeFrame,
    chainParts,
    ribbonParts,
    cableParts,
    twistedParts,
    tapeParts,
    simpleLineParts,
    arrowParts,
    arrowLength,
    trimCenter,
    ROPE_ENDS,
    buildNoteShell,
    sketchPath,
    buildSketchOverlay,
    buildFlowOverlay,
    buildFocusOverlay,
    setRopeSettings,
    getRopeSettings,
  };
})();
