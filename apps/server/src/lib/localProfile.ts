import { z } from "zod";

export const localProfileSchema = z.object({
  id: z.uuid(),
  nickname: z.string().max(32, "昵称最多 32 个字符").refine(value => !!value.trim(), "昵称不能为空")
    .refine(value => !/[\u0000-\u001f\u007f]/.test(value), "昵称不能包含控制字符"),
  avatar: z.string().max(350000, "头像过大，请重新选择图片")
    .refine(value => value === "" || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value), "头像仅支持本地 PNG、JPEG 或 WebP 图片"),
});

export type LocalProfile = z.infer<typeof localProfileSchema>;
