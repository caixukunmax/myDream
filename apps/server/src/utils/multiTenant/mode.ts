import conf from "@/utils/conf";
import { appProduct } from "@/lib/product";

export const creationPort = 10888;

export function isEnabled() { return !appProduct.localOnly && conf.get("settings", {}).multiTenantEnabled === true; }
