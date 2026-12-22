import { useAppLanguage } from "@/ui/AppLanguageProvider";
import { RubyText } from "@/ui/RubyText";
import type { CatalogText, NovelTargetLanguage } from "./contracts";
import { novelDisplayRuns } from "./displayText";

export function NovelText({ value, fontSize, target }: { value: CatalogText; fontSize?: number; target?: NovelTargetLanguage }) {
  const { language } = useAppLanguage();
  return <RubyText runs={novelDisplayRuns(value, language, target)} fontSize={fontSize} />;
}
