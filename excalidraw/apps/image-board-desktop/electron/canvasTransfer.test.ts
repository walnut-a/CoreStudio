import { describe, expect, it } from "vitest";
import { localFilePaths, captureCanvasTransfer, pathsFromText } from "./canvasTransfer";

function data(plain: string, uri = "", files = 0) {
  return {
    getData: (type: string) => type === "text/uri-list" ? uri : type === "text/plain" ? plain : "",
    files: { length: files },
  } as DataTransfer;
}

describe("本地文件粘贴和拖入", () => {
  it("对网址解码一次，保留路径里的百分号、井号、空格和中文", () => {
    const name = "/Users/我/.codex/奇塑 60/挑选与对照 #1%20.html";
    expect(localFilePaths(data(new URL("file://" + encodeURI(name).replace("#", "%23")).href + "?a=1#slide"))).toEqual([name]);
    expect(localFilePaths(data('"' + name + '"'))).toEqual([name]);
    expect(localFilePaths(data("file://localhost/tmp/board.htm"))).toEqual(["/tmp/board.htm"]);
  });

  it("加号菜单读取的剪贴板纯文本和画布粘贴遵守相同的路径规则", () => {
    const value = "file:///tmp/%E5%90%8D%20A.html\n/tmp/image.png";
    expect(pathsFromText(value)).toEqual(["/tmp/名 A.html", "/tmp/image.png"]);
    expect(pathsFromText(value)).toEqual(localFilePaths(data(value)));
    expect(pathsFromText("")).toBeNull();
    expect(pathsFromText("标题\n/tmp/image.png")).toBeNull();
  });

  it("读取带注释的链接列表，保留顺序，不重复导入同一路径", () => {
    expect(localFilePaths(data("网页标题", "# test\r\nfile:///tmp/one.md\r\nfile:///tmp/2.PNG\r\nfile:///tmp/one.md"))).toEqual(["/tmp/one.md", "/tmp/2.PNG"]);
    expect(localFilePaths(data("/tmp/a.svg\n'/tmp/中文 1.txt'"))).toEqual(["/tmp/a.svg", "/tmp/中文 1.txt"]);
    expect(localFilePaths(data("/tmp/a.png", "", 1))).toBeNull();
  });

  it.each(["文字 /a.html", "hello\n/a.txt", "https://example.org/a.png", "file://remote/a.md", "//remote/a.md",
    "file:////remote/a.md", "file:///a%2Fb.md", "file:///a%00b.html", "file:///错%zz.html", "a.html", "/tmp/目录", "/tmp/a.json"])("不接管 %s", text => {
    expect(localFilePaths(data(text))).toBeNull();
  });

  it("只在真实事件派发期间允许消费一次，不接受脚本构造的事件", () => {
    const transfer = captureCanvasTransfer();
    const event = { type: "paste", isTrusted: true, eventPhase: 1, clipboardData: data("/tmp/test.md") };
    transfer.capture(event as ClipboardEvent);
    expect(transfer.take()).toEqual(["/tmp/test.md"]);
    expect(transfer.take()).toBeNull();
    transfer.capture({ ...event, isTrusted: false } as ClipboardEvent);
    expect(transfer.take()).toBeNull();
    transfer.capture(event as ClipboardEvent);
    event.eventPhase = 0;
    expect(transfer.take()).toBeNull();
    transfer.capture({ type: "drop", isTrusted: true, eventPhase: 1, dataTransfer: data("", "file:///tmp/1.html") } as DragEvent);
    expect(transfer.take()).toEqual(["/tmp/1.html"]);
  });
});
