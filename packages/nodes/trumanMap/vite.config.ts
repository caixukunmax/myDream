import { createNodeConfig } from "@mydream/nodes-scaffold";
import { compressNode } from "./nodeCompression.ts";
import { compactAnimationData } from "./animationDataCompaction.ts";

const config = createNodeConfig({
  name: "trumanMap",
  displayName: "白模预演TrumanMap",
  author: "myDream",
  github: "https://github.com/caixukunmax/myDream",
}, import.meta.url);

export default { ...config, plugins: [compactAnimationData(), compressNode(), ...config.plugins ?? []] };
