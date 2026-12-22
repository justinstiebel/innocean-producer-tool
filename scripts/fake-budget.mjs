// An invented production budget laid out like a SCoPE PDF: a summary page,
// then numbered lines in columns. For tests and demos only; every name and
// figure is made up.

const de = (n) => n.toLocaleString("de-DE", { maximumFractionDigits: 0 });

// code, label, count, days, rate
const LINES = {
  1: { title: "PRE-PRODUCTION", rows: { a: ["Recce", [["1.101", "Location Scout", 1, 5, 400], ["1.116", "Scout Van", 1, 5, 60]]], b: ["Casting", [["1.201", "Casting Family", 1, 1, 4200]]], c: ["PPM", []], d: ["Miscellaneous", [["1.402", "Pictures per Storyboard", 30, 1, 55]]] } },
  2: { title: "CAST", rows: { a: ["Actors + Extras", [["2.101", "Principal 1: Mother", 1, 4, 600], ["2.103", "Principal 2: Father", 1, 4, 600], ["2.310", "Background Extras", 20, 1, 150]]], b: ["Buyout: Actors + Extras", [["2.201", "Buyout Principals", 2, 1, 4500]]], c: ["Miscellaneous", [["2.501", "Precision Driver", 1, 2, 900]]], d: ["Voice - artists", [["2.601", "Session Fee", 1, 1, 750]]] } },
  3: { title: "SALARIES", rows: { a: ["Director", [["3.101", "Director", 1, 4, 18000]]], b: ["Production", [["3.202", "Producer", 1, 24, 700], ["3.206", "Production Manager", 1, 18, 420], ["3.221", "Runner", 3, 6, 180]]], c: ["Directors crew", [["3.301", "1st AD", 1, 8, 560]]], d: ["Camera crew", [["3.401", "DoP", 1, 6, 3200], ["3.403", "Focus Puller", 1, 5, 560]]], e: ["Sound crew", [["3.501", "Sound Engineer", 1, 3, 480]]], f: ["Electricians + grips", [["3.601", "Key Grip", 1, 6, 520], ["3.605", "Gaffer", 1, 6, 520]]], g: ["Make-up", [["3.701", "Make Up", 1, 4, 520]]], h: ["Miscellaneous", []] } },
  4: { title: "EQUIPMENT", rows: { a: ["Camera", [["4.101", "Camera Package", 1, 4, 4800]]], b: ["Grip", [["4.201", "Dolly", 1, 4, 900]]], c: ["Lighting", [["4.301", "Light Package", 1, 4, 2600]]], d: ["Sound", [["4.401", "Sound Recorder", 1, 3, 420]]], e: ["Miscellaneous + Helicopter", [["4.503", "Drone incl. Pilot", 1, 1, 2900]]], f: ["Transports", [["4.701", "Camera Van", 2, 5, 210]]] } },
  5: { title: "ART DEPARTMENT", rows: { a: ["Personnel", [["5.101", "Production Designer", 1, 14, 900], ["5.112", "Stylist", 1, 10, 780]]], b: ["Material - costs", [["5.201", "Set Dressing Home", 1, 1, 9500], ["5.216", "Wardrobe Family", 4, 1, 800]]] } },
  6: { title: "STUDIO COSTS", rows: { a: ["Personnel", []], b: ["Studio", []], c: ["Material - costs", []] } },
  7: { title: "LOCATION", rows: { a: ["Personnel", [["7.101", "Location Security", 2, 4, 350]]], b: ["Location", [["7.201", "House", 1, 2, 6500], ["7.202", "City Street Permit", 1, 1, 4800]]], c: ["Material - costs", [["7.302", "Catering", 60, 4, 38], ["7.401", "Minivans", 4, 5, 160]]] } },
  8: { title: "STOCK, PROCESSING, HDD", rows: { a: ["Stock, processing and harddrive", [["8.101", "Hard Drives", 3, 1, 420]]] } },
  9: { title: "POSTPRODUCTION", rows: { a: ["Personnel", [["9.101", "Post Producer", 1, 20, 520]]], b: ["Conceptual work", []], c: ["Grading | Colour Correction", [["9.301", "Grading Suite", 1, 3, 2800]]], d: ["Offline Edit", [["9.401", "Edit Suite", 1, 12, 650]]], e: ["Motion Graphics | 2D", []], f: ["3D Animation", []], g: ["Online | Compositing", [["9.701", "Compositing", 2, 12, 1100]]], h: ["Usage rights", []], i: ["Animation - Other", []], j: ["Recording & Dubbing", [["9.1001", "Sound Studio", 1, 3, 1900]]], k: ["Filmfinishing", []] } },
  10: { title: "INSURANCE", rows: { "": ["", [["10.101", "Production Insurance", 1, 1, 9800]]] } },
  11: { title: "SUNDRIES", rows: { "": ["", [["11.101", "Office and Communication", 1, 1, 4100], ["11.104", "Carbon Report", 1, 1, 1200]]] } },
  12: { title: "MUSIC", rows: { "": ["", [["12.101", "Composition", 1, 1, 12500]]] } },
  13: { title: "TRAVEL", rows: { a: ["Actors", [["13.101", "Flights Cast", 4, 1, 380]]], b: ["Crew", [["13.201", "Flights Crew", 9, 1, 380], ["13.204", "Hotel Crew", 9, 6, 165]]] } },
};

const sum = (lines) => lines.reduce((a, [, , m, t, r]) => a + m * t * r, 0);

export function fakeBudget({ company, title }) {
  const pages = [];
  const word = (x, y, t, right = false) => `<span style="${right ? `right:${595 - x}pt` : `left:${x}pt`};top:${y}pt">${t}</span>`;

  let total = 0;
  let y = 90;
  let page = [word(266, 30, "© SCoPE KVA"), word(69, 50, company), word(213, 50, title), word(492, 50, "15.12.26"), word(213, 66, "This offer is valid until 31.1.2027")];
  for (const [no, { title: name, rows }] of Object.entries(LINES)) {
    const entries = Object.entries(rows);
    const section = entries.reduce((a, [, [, l]]) => a + sum(l), 0);
    total += section;
    entries.forEach(([letter, [label, lines]], i) => {
      if (i === 0) page.push(word(74, y, `${no}. ${name}`));
      if (letter) page.push(word(201, y, `${letter}) ${label}`));
      page.push(word(395, y, de(sum(lines)), true));
      if (i === entries.length - 1) page.push(word(478, y, de(section), true));
      y += 11;
    });
  }
  page.push(word(74, y + 6, "SUBTOTAL"), word(395, y + 6, de(total), true), word(74, y + 18, "DISCOUNT"), word(74, y + 30, "PRODUCTIONCOSTS EXCLUSIVE OF VAT"), word(395, y + 30, de(total), true));
  pages.push(page);

  for (const [no, { title: name, rows }] of Object.entries(LINES)) {
    page = [word(26, 14, "SCoPE"), word(75, 34, `${no}. ${name}`)];
    y = 48;
    for (const [, [label, lines]] of Object.entries(rows)) {
      page.push(word(75, y, (label || name).toUpperCase()), word(205, y, "M/Q"), word(234, y, "T/D"), word(267, y, "€"), word(292, y, "OT €"), word(317, y, "TOTAL €"), word(500, y, "∑ €"));
      y += 10;
      for (const [code, text, m, t, r] of lines) {
        const amount = de(m * t * r);
        page.push(word(86, y, `${code} ${text}`), word(213, y, de(m), true), word(242, y, de(t), true), word(284, y, de(r), true), word(343, y, amount, true), word(518, y, amount, true));
        y += 10;
      }
      page.push(word(75, y, `SUBTOTAL ${(label || name).toUpperCase()}`), word(518, y, de(sum(lines)), true));
      y += 20;
    }
    pages.push(page);
  }
  const html = `<!doctype html><meta charset="utf-8"><style>@page{size:595pt 842pt;margin:0}body{margin:0;font:6.5pt Arial,sans-serif}section{position:relative;width:595pt;height:841pt;overflow:hidden;break-after:page}span{position:absolute;white-space:nowrap}</style>${pages.map((p) => `<section>${p.join("")}</section>`).join("")}`;
  return { html, total, lines: Object.values(LINES).flatMap((s) => Object.values(s.rows).flatMap(([, l]) => l)).length };
}

// The PDF itself, printed by a Playwright browser.
export async function fakeBudgetPdf(browser, options) {
  const { html, total, lines } = fakeBudget(options);
  const page = await browser.newPage();
  await page.setContent(html);
  const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  await page.close();
  return { pdf, total, lines };
}
