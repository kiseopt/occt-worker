import createElement from "lucide/createElement.js";
import arrowDown from "lucide/icons/arrow-down-to-line.js";
import box from "lucide/icons/box.js";
import code from "lucide/icons/code-xml.js";
import download from "lucide/icons/download.js";
import folder from "lucide/icons/folder-open.js";
import maximize from "lucide/icons/maximize-2.js";
import refresh from "lucide/icons/refresh-cw.js";
import square from "lucide/icons/square.js";

const icons = { "arrow-down-to-line": arrowDown, box, "code-2": code, download, "folder-open": folder, "maximize-2": maximize, "refresh-cw": refresh, square };
for (const element of document.querySelectorAll("[data-lucide]")) {
  const svg = createElement(icons[element.dataset.lucide]);
  svg.setAttribute("aria-hidden", "true");
  element.replaceWith(svg);
}
