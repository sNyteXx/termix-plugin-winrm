import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import type { TermixApp } from "@termix-ssh/plugin-sdk/frontend";
import { SessionHosts } from "../../src/frontend/SessionHosts";
vi.mock("@termix-ssh/plugin-sdk/frontend", () => ({
  usePermission: () => true,
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@termix-ssh/plugin-sdk/ui", () => ({ LoadingState: () => null }));

it("reads only selected WinRM hosts and keeps other results visible when a host fails", async () => {
  const host = (id: string, tags: string[], enabled = true) => ({
    id,
    name: "RDS " + id,
    tags,
    pluginSettings: { winrm: { enableWinrm: enabled } },
  });
  const post = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({
      data: {
        state: "completed",
        errors: [],
        output: JSON.stringify({
          agent: "Running",
          active: 0,
          fslogix: "3.26.1",
        }),
      },
    });
  const app = {
    listHosts: async () => [
      host("1", ["role:rdsh"]),
      host("2", []),
      host("3", ["role:rdsh"], false),
      host("4", ["role:rdsh"]),
      host("5", ["role:rdsh", "lifecycle:retired"]),
    ],
    api: { post },
  } as unknown as TermixApp;
  const view = render(<SessionHosts app={app} isVisible={false} />);
  await Promise.resolve();
  expect(post).not.toHaveBeenCalled();
  view.rerender(<SessionHosts app={app} isVisible />);
  expect(await screen.findByText("3.26.1")).toBeTruthy();
  expect(screen.getByText("overview.failed")).toBeTruthy();
  expect(screen.getByText("0")).toBeTruthy();
  view.rerender(<SessionHosts app={app} isVisible={false} />);
  view.rerender(<SessionHosts app={app} isVisible />);
  await Promise.resolve();
  expect(post.mock.calls.map((call) => call[1].hostId)).toEqual([1, 4]);
});
