import type { PlazaSelection } from "@toonflow/node-shared/plazaSelection";
import type { Entry } from "./catalog";

// 本地编写的画面指导。预览文件只用于浏览，不作为生成请求的附件。
const directions: Record<string, string> = {
  古偶仙侠风: "轻柔逆光勾边，薄雾层叠，衣料和发丝有飘逸的运动感，画面通透",
  武侠江湖风: "写实东方武侠电影质感，山水留白，侧逆光刻画人物轮廓，动作干净凌厉",
  新中式美学风: "借用水墨的虚实层次与园林借景，强调材质纹理和克制的留白",
  民国谍战风: "民国谍战片质感，窗格切割硬光，用前景遮挡和暗部细节营造悬疑",
  港风复古风: "复古港片质感，街灯光晕与反光交叠，轻微胶片颗粒和浓郁暗部",
  年代怀旧风: "旧电影的柔和反差，轻微褪色与细颗粒，生活化的自然光",
  都市精英风: "现代都市商业电影风格，玻璃与金属反射，利落线条，精确控光",
  中式民俗怪谈风: "中式民俗志怪视觉，局部烛光划破大面积阴影，雾气中显出若隐若现的细节",
  高美感风: "细腻肌理，柔和高光过渡，简洁背景与富有层次的光影",
  末日废土风: "粗粝废土电影质感，风沙形成空气透视，斑驳的金属和风化纹理",
  "3D国漫风": "三维国漫渲染，精雕造型、丝织物细节、体积光和层次分明的环境",
  "2D国风动画风": "二维手绘国风动画，流畅线描、平涂色块与水墨晕染背景",
  国风经典美术片风: "传统美术片质感，宣纸纹理、写意笔触和富有韵律的造型变化",
  粘土动画风: "手作黏土定格质感，圆润造型保留指纹和材质凹痕，微缩布景光影",
  三分法构图: "将主体置于三分线交点附近，沿视线方向留出空间",
  中心对称构图: "主体置于中轴，左右环境对称平衡",
  对角线构图: "让主体与环境的主要线条沿对角线延展，形成纵深",
  十字形构图: "水平线与垂直线交汇在主体，强化视觉中心",
  "L 形构图": "用一侧垂直前景和底部横向线条围合主体，另一侧留白",
  "S 形构图": "以蜿蜒的 S 形引导线从前景通向远处主体",
  圆形构图: "用环形元素包围主体，视线向圆心聚拢",
  金字塔构图: "以稳定的宽底三角排列主体，视觉重心靠近顶点",
  放射线构图: "让多条透视线向主体所在的消失点汇聚",
  黄金螺旋构图: "沿黄金螺旋安排视觉层次，焦点落在螺旋内核",
  框架构图: "用门窗或前景轮廓形成画中框，将主体纳入框内",
  水平线构图: "以清晰平直的横向线条分割画面，保持地平线稳定",
  一镜到底: "全程连续拍摄，运镜平顺衔接动作，不切镜，不跳时空",
  舒缓平稳: "延长镜头停留，缓慢平滑移动，给动作起落留出时间",
  多景别交替: "全景交代环境，中景跟随行动，近景呈现细节，切换保持动作连贯",
  蒙太奇快切: "按动作重音快速切换短镜头，以相关细节形成紧凑蒙太奇",
  升格变速: "关键动作段平滑减速呈现细节，结束时自然恢复常速",
  抽帧拖影: "用阶梯式抽帧表现运动，保留有方向性的长曝光残影",
  正反交替: "在视线两端切换正反打，保持轴线、视线与空间关系一致",
  渐进加速: "镜头从长到短逐步加快剪辑，在动作峰值处收束",
  交叉剪辑: "交替展示两条同步推进的行动线，以动作或视线衔接",
};

export function describeChoice(item: Entry): PlazaSelection {
  const colors = item.colors?.filter(color => /^#[a-f0-9]{6}$/i.test(color));
  const detail = item.description?.trim() || directions[item.title];
  const palette = colors?.length ? "参考色板 " + colors.join("、") : "";
  const instruction = [item.title, detail, palette].filter(Boolean).join("，");
  return { id: item.id, title: item.title, instruction, ...(colors?.length ? { colors } : {}) };
}

export async function directorChoices(signal: AbortSignal): Promise<Entry[]> {
  const response = await fetch(import.meta.env.BASE_URL + "directorStyles/catalog.json", { signal });
  if (!response.ok) throw new Error("导演色卡目录无法读取");
  const cards: { id: string; nameZh: string; nameEn: string; definition: string; primary: { hex: string }[]; cardCount: number }[] = await response.json();
  return cards.map(card => ({
    id: "director/" + card.id, source: "我的风格", kind: "风格", title: card.nameZh, author: card.nameEn,
    description: card.definition, colors: card.primary.map(color => color.hex), hasDirectorCover: card.cardCount > 0,
  }));
}
