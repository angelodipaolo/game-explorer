import { describe, expect, it } from "vitest";
import { copiesShort, copyKey, copyLabel, copyShort, isFormat, resolveFormat, storedFormat } from "./formats";

describe("copyLabel", () => {
  it("says nothing at all for a physical copy", () => {
    // A shelf of cartridges that labelled every one of them "Physical" would
    // spend its best pixels repeating the premise. The label marks exceptions.
    expect(copyLabel("n64", "physical")).toBe("N64");
    expect(copyLabel("nes", null)).toBe("NES");
    expect(copyLabel("snes", undefined)).toBe("SNES");
  });

  it("names the console first and the service second", () => {
    // The console is what the game *is*; how you have it qualifies that.
    expect(copyLabel("n64", "nso")).toBe("N64 · Switch Online");
    expect(copyLabel("nes", "nso")).toBe("NES · Switch Online");
  });

  it("falls back to physical for a value the app does not know", () => {
    // A hand-edited row, or a column written before this one existed. A copy
    // with a nonsense format is still a copy, and reading it as an unlabelled
    // cartridge is the honest failure — it is what every row was until now.
    expect(copyLabel("n64", "steam")).toBe("N64");
    expect(copyLabel("n64", "")).toBe("N64");
  });
});

describe("copyShort", () => {
  it("abbreviates the service, not the console", () => {
    expect(copyShort("n64", "nso")).toBe("N64 · NSO");
    expect(copyShort("n64", "physical")).toBe("N64");
  });
});

describe("copyKey", () => {
  it("keeps the bare slug for physical so every saved link still parses", () => {
    // `?platform=nes` has been shareable since the shelf existed. Renaming the
    // common case to `nes.physical` would have broken all of them.
    expect(copyKey("nes", "physical")).toBe("nes");
    expect(copyKey("nes", null)).toBe("nes");
  });

  it("gives the service copy its own key, so the sheet can list it separately", () => {
    expect(copyKey("n64", "nso")).toBe("n64.nso");
  });

  it("never collides between a console and a service copy of another", () => {
    expect(copyKey("n64", "nso")).not.toBe(copyKey("n64", "physical"));
  });
});

describe("resolveFormat", () => {
  it("takes the spellings a person or a spreadsheet actually writes", () => {
    for (const v of ["NSO", "nso", "Switch Online", "Nintendo Switch Online", "switch-online", "Virtual Console"]) {
      expect(resolveFormat(v)).toBe("nso");
    }
    for (const v of ["physical", "Cartridge", "cart", "Disc", "boxed"]) {
      expect(resolveFormat(v)).toBe("physical");
    }
  });

  it("refuses what it does not know rather than guessing a default", () => {
    // A null here becomes a 400 naming the field. Silently defaulting an
    // unrecognised column to "physical" would file a subscription game on the
    // shelf as a cartridge — the exact thing this column prevents.
    expect(resolveFormat("steam")).toBeNull();
    expect(resolveFormat("")).toBeNull();
    expect(resolveFormat(null)).toBeNull();
    expect(resolveFormat(undefined)).toBeNull();
  });
});

describe("isFormat / storedFormat", () => {
  it("guards the write path and forgives the read path", () => {
    // Writes are strict: `isFormat` is what the API validates against.
    expect(isFormat("nso")).toBe(true);
    expect(isFormat("physical")).toBe(true);
    expect(isFormat("steam")).toBe(false);
    expect(isFormat(null)).toBe(false);
    // Reads never throw: a row is always rendered as something.
    expect(storedFormat("steam")).toBe("physical");
    expect(storedFormat("nso")).toBe("nso");
  });
});

describe("copiesShort", () => {
  const copy = (platform: string, format = "physical") => ({ platform, format });

  it("lists consoles for an ordinary multi-platform game", () => {
    expect(copiesShort([copy("nes"), copy("snes")])).toBe("NES · SNES");
    expect(copiesShort([copy("n64")])).toBe("N64");
  });

  it("names a console once when it holds two copies", () => {
    // The bug this function exists for: a cartridge and a Switch Online copy
    // of Super Mario 64 rendered "N64 · N64 · NSO", which reads as three
    // systems.
    expect(copiesShort([copy("n64"), copy("n64", "nso")])).toBe("N64 +NSO");
  });

  it("distinguishes 'also on NSO' from 'only on NSO'", () => {
    // Neither may collapse into the other. `N64` alone would hide a
    // subscription copy; `N64 · NSO` alone would hide a cartridge.
    expect(copiesShort([copy("n64", "nso")])).toBe("N64 · NSO");
    expect(copiesShort([copy("n64"), copy("n64", "nso")])).toBe("N64 +NSO");
  });

  it("keeps the caller's console order, which groupShelf sorts by era", () => {
    expect(copiesShort([copy("nes"), copy("n64", "nso"), copy("gamecube")])).toBe("NES · N64 · NSO · GameCube");
  });

  it("is unfazed by a format it does not know", () => {
    expect(copiesShort([copy("nes", "steam")])).toBe("NES");
  });
});
