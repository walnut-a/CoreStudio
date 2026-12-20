import { createRoot } from "react-dom/client";
import "../../App.css";
import "../../components/WorkbenchTopbar.css";
import { loadImages } from "./assets";
import { Workbench } from "./Workbench";
import "./workbench.css";

const mount = document.getElementById("root")!;
loadImages()
  .then((files) => {
    mount.removeAttribute("style");
    createRoot(mount).render(<Workbench files={files} />);
  })
  .catch((error) => {
    mount.textContent = "示例素材没有载入，请刷新页面重试。";
    console.error(error);
  });
