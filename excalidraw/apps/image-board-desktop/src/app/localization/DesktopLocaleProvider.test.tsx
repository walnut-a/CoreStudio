import { act, render } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import type { DesktopLocaleSettings } from "../../shared/desktopLocale";
import {
  DesktopLocaleProvider,
  useDesktopLocale,
} from "./DesktopLocaleProvider";

const CurrentLocale = () => {
  const { locale, preference } = useDesktopLocale();
  return (
    <output>
      {preference}/{locale}
    </output>
  );
};

it("keeps an open project in sync when another view changes language during startup", async () => {
  let completeLoad!: (settings: DesktopLocaleSettings) => void;
  const startup = new Promise<DesktopLocaleSettings>((resolve) => {
    completeLoad = resolve;
  });
  let notify!: (settings: DesktopLocaleSettings) => void;
  const unsubscribe = vi.fn();
  vi.stubGlobal("imageBoardDesktop", {
    loadLocaleSettings: () => startup,
    onLocaleSettingsChanged(listener: typeof notify) {
      notify = listener;
      return unsubscribe;
    },
  });
  try {
    const project = render(
      <DesktopLocaleProvider>
        <CurrentLocale />
      </DesktopLocaleProvider>,
    );
    act(() => notify({ preference: "zh-CN", locale: "zh-CN" }));
    await act(async () => completeLoad({ preference: "en", locale: "en" }));
    expect(project.getByRole("status").textContent).toBe("zh-CN/zh-CN");
    act(() => notify({ preference: "system", locale: "en" }));
    expect(project.getByRole("status").textContent).toBe("system/en");
    project.unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
