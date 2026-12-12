import { StudioContentBoard } from "@/app/components/studio/studio-content-board";

export default function StudioBoardFixture() {
  return <main className="p-4"><StudioContentBoard designs={[]} videos={[{ id: "sample-video", title: "Sample reel" }]} /></main>;
}
