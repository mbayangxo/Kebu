import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { SiteAssetsPanel } from "@/app/components/create/site-assets-panel";
import { BuilderEditablePreview } from "@/app/components/create/builder-editable-preview";
import { defaultKdirectionHomeProps } from "@/lib/create/kdirection-defaults";
import { validateWebsiteDefinition } from "@/lib/create/website-schema";
import { planMediaAssetApply } from "@/lib/create/builder-media-drop";

Object.assign(window, { React });
function Fixture() {
  const [url, setUrl] = useState("");
  const [photos, setPhotos] = useState<unknown[]>([]);
  const props = { ...defaultKdirectionHomeProps(), collagePhotos: photos };
  const result = validateWebsiteDefinition({
    schemaVersion: "website-v1", title: "Touch",
    theme: { primary: "#0A0A0A", accent: "#FFF86B", background: "#e8e0f0", text: "#0A0A0A",
      fontDisplay: "Oswald", fontBody: "Arial", spacing: "comfortable" },
    pages: [{ slug: "home", title: "Home", sections: [{ id: "kd-home", type: "kdirection-home", props }] }],
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return <>
    {!url && <SiteAssetsPanel projectId="demo" onPlacePhoto={setUrl} />}
    <BuilderEditablePreview definition={result.data} pageSlug="home" canvasFill
      editor={{ selectedSectionId: null, onSelectSection() {}, onPatchSection() {}, onMoveFreeTextBlock() {} }}
      placement={url ? { cancel: () => setUrl(""), place(id, drop) {
        const plan = planMediaAssetApply({ url, kind: "image" }, { pageId: "home", selectedSectionId: id, drop,
          sections: [{ id: "kd-home", page_id: "home", section_type: "kdirection-home", props }] });
        if (plan.action !== "collage") throw new Error("Expected collage");
        setPhotos(plan.photos);
        setUrl("");
      } } : undefined} />
    <output data-testid="placed-photos">{JSON.stringify(photos)}</output>
  </>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
