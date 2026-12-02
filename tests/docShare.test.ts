import { describe, it, expect } from "vitest";
import { whatsappLink, pdfName } from "@/lib/docShare";

describe("estimate share helpers", () => {
  it("opens the customer's own WhatsApp chat when a phone is known", () => {
    expect(whatsappLink("+91 98100-12345", "Estimate EST-1")).toBe("https://wa.me/919810012345?text=Estimate%20EST-1");
    expect(whatsappLink("09810012345", "x")).toBe("https://wa.me/919810012345?text=x");
  });
  it("falls back to WhatsApp's contact picker without a valid phone", () => {
    expect(whatsappLink(null, "x")).toBe("https://wa.me/?text=x");
    expect(whatsappLink("12345", "x")).toBe("https://wa.me/?text=x");
  });
  it("makes a safe PDF file name", () => {
    expect(pdfName("Final Estimate FE/24-25/0012")).toBe("Final Estimate FE-24-25-0012.pdf");
    expect(pdfName("  ")).toBe("document.pdf");
  });
});
