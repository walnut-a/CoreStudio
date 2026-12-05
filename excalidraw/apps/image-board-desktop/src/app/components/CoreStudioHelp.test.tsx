import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { copy, setActiveDesktopLocale } from "../copy";
import { CoreStudioHelpHeader } from "./CoreStudioHelp";
import { WelcomePane } from "./WelcomePane";

afterEach(() => {
  cleanup();
  setActiveDesktopLocale("zh-CN");
  vi.unstubAllGlobals();
});

it.each([
  ["zh-CN", "https://getcorestudio.com/zh/"],
  ["en", "https://getcorestudio.com/"],
] as const)(
  "links help and startup to the %s CoreStudio website",
  (locale, url) => {
    setActiveDesktopLocale(locale);
    const openExternal = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("imageBoardDesktop", { openExternal });
    const help = render(<CoreStudioHelpHeader locale={locale} />);
    expect(help.getByText(copy.help.about).textContent).toContain("Excalidraw");
    const link = help.getByRole("link", { name: copy.help.website });
    expect(link.getAttribute("href")).toBe(url);
    expect(fireEvent.click(link)).toBe(false);
    expect(openExternal).toHaveBeenCalledWith(url);
    help.unmount();

    const home = render(
      <WelcomePane
        loading={false}
        onCreateProject={vi.fn()}
        onOpenProject={vi.fn()}
      />,
    );
    expect(
      home.getByRole("link", { name: copy.help.website }).getAttribute("href"),
    ).toBe(url);
  },
);
