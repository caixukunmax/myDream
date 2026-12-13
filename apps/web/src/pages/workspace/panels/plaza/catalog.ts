import { reactive } from "vue";
import { IconMoodSmile, IconCircles, IconPalette, IconFocus2, IconClockPlay, IconBox, IconTextCaption } from "@tabler/icons-vue";

export const categories = [
  { name: "角色", icon: IconMoodSmile }, { name: "风格", icon: IconCircles }, { name: "配色", icon: IconPalette },
  { name: "构图", icon: IconFocus2 }, { name: "节奏", icon: IconClockPlay }, { name: "特效", icon: IconBox }, { name: "提示词", icon: IconTextCaption },
] as const;
export type Category = typeof categories[number]["name"];
export type Kind = Exclude<Category, "提示词">;
export type Media = { directory: string; path: string };
export type Entry = {
  id: string; title: string; kind: Kind; source: string; files?: (Media | null)[]; colors?: string[];
  guide?: string; author?: string; description?: string; model?: string; tags?: string[]; approximate?: boolean; unnamed?: boolean;
  hasDirectorCover?: boolean;
};
export type Library = { entries: Entry[]; stars: string[]; recent: string[] };
export const roleViews = ["全身照", "面部特写", "表情拼图", "多视图"];
export const filters = [
  ["性别", "男", "女", "其他"], ["年龄段", "儿童", "少年", "青年", "中年", "老年"], ["文化区域", "东亚", "东南亚", "南亚", "欧美", "其他"],
];
// 仅在当前会话记住上次浏览位置，不将面板状态写入项目。
export const panelState = reactive({
  category: "角色" as Category, pinned: false, width: 320,
  sources: { 角色: "我的角色", 风格: "影视风格", 配色: "官方配色", 构图: "官方构图", 节奏: "官方节奏", 特效: "官方特效" } as Record<Kind, string>,
});

function titles(kind: Kind, source: string, names: string): Entry[] {
  return names.split("、").map(title => ({ id: source + "/" + title, title, kind, source }));
}

const guides = [
  "M53 0V90M107 0V90M0 30H160M0 60H160", "M80 0V90", "M0 90L160 0", "M80 0V90M0 45H160",
  "M53 0V67H160", "M86 14C30 22 129 27 59 39S167 51 123 79Q110 86 87 90", "M80 10A35 35 0 1 0 80 80A35 35 0 1 0 80 10",
  "M5 86L80 12L155 86Z", "M0 0L160 98M0 98L160 0M0 18L160 80M0 80L160 18M44 0L116 98M44 98L116 0",
  "M5 0C121 -10 83 111 29 90C-17 72 7 25 40 44C69 63 40 93 27 77C17 64 33 57 37 67Q40 76 30 73",
  "M31 9H129Q140 9 140 20V68Q140 78 129 78H31Q20 78 20 68V20Q20 9 31 9Z", "M0 61H160",
];
// 色块与封面分开保存，自定义封面不会改动生成使用的色值。
const palettes = [
  "暗黑绿色调 0C1406 131F0A 1C3212 2B5624 52A65E", "清冷蓝色调 010000 030301 050705 051011 0D3D46",
  "月光蓝色调 0F1819 062651 093B82 1258A6 4D89C4", "暖阳金色调 2D3F31 746139 B0773B BD8140 C98C49",
  "荒漠燃橙色调 411406 8A290D B54015 DE6424 EB7830", "暗红夜幕色调 090400 200602 280804 3F0C08 641D18",
  "粉紫暮色色调 1F1F2C 322D41 5E4961 946A83 9A758B", "暖沙褐调色调 36251D 9D7D67 C7AF9B DEC2A9 F3D5B3",
  "黑白光影色调 010101 050505 090909 1B1B1B 828282", "红金迷醉色调 150E06 4C120E 88211D B23D2A D78A4D",
  "复古红绿色调 0C110E 37150B 3E200E 523112 845526", "朦胧霓虹色调 161A17 26231C 2A342C 314B3E 42776A",
  "马卡龙色色调 384129 853618 736453 BA6F55 AE7C58", "红蓝幻境色调 140202 18070C 1D142C 6E0009 103B6B",
  "蓝紫流金色调 0B052C 130958 251269 371A7C 683E48", "缤纷糖果色调 817994 ACA1B8 C2CEDB EECED1 EDE4E0",
  "橙青迷境色调 3A1102 521102 5D1705 5A260D 5E6A42", "午夜青调色调 09131B 0E1F2C 152C3A 244655 688B98",
];

const known: Entry[] = [
  ...titles("角色", "官方角色", "姜饼卫兵、圣诞树女孩、冷杉猫、驯鹿小狗、圣诞老人"),
  ...titles("风格", "影视风格", "古偶仙侠风、武侠江湖风、新中式美学风、民国谍战风、港风复古风、年代怀旧风、都市精英风、中式民俗怪谈风、高美感风、末日废土风、3D国漫风、2D国风动画风、国风经典美术片风、粘土动画风")
    .map((entry, index) => index < 12 ? entry : { ...entry, id: "影视风格/slot" + (index + 1) }),
  ...titles("风格", "Lib 风格", "Seedream 5.0 pro、AWPainting、GhostMix鬼混、SDXL-Anime｜天空之境、腾讯混元-DiT、Seedream"),
  ...palettes.map((row, index) => {
    const [title, ...values] = row.split(" ");
    const entry = titles("配色", "官方配色", title!)[0]!;
    if (index >= 12) entry.id = "官方配色/slot" + (index + 1); // 保留原卡位的收藏及本地覆盖。
    return { ...entry, colors: values.map(value => "#" + value) };
  }),
  ...titles("构图", "官方构图", "三分法构图、中心对称构图、对角线构图、十字形构图、L 形构图、S 形构图、圆形构图、金字塔构图、放射线构图、黄金螺旋构图、框架构图、水平线构图")
    .map((item, index) => ({ ...item, guide: guides[index] })),
  ...titles("节奏", "官方节奏", "一镜到底、舒缓平稳、多景别交替、蒙太奇快切、升格变速、抽帧拖影、正反交替、渐进加速、交叉剪辑")
    .map((entry, index) => index < 2 ? entry : { ...entry, id: "官方节奏/slot" + (index + 1) }),
  ...titles("特效", "官方特效", "掀开幕布、Windows桌面、瞬息万变、平行宇宙、美食飞溅、意外升格镜头、光影同行、心动瞬间、时空切换转场、建筑重构FPV、电风扇换装、巨手穿搭、鼠标变装、物体悬浮、3D广告牌、微缩世界、迷你小人、芭比变身"),
];

// 只对齐本机采集到的可见条目数。无法核对标题的卡位允许命名，不冒充原版条目。
const counts: Record<string, number> = { 官方角色: 30, 影视风格: 14, "Lib 风格": 41, 官方配色: 18, 官方构图: 12, 官方节奏: 9, 官方特效: 79 };
export const presets = Object.entries(counts).flatMap(([source, count]) => {
  const items = known.filter(item => item.source === source);
  const kind = items[0]!.kind;
  for (let n = items.length + 1; n <= count; n++) {
    items.push({ id: source + "/slot" + n, title: kind + "预留位 " + n, kind, source, unnamed: true });
  }
  return items;
});
