import { UnauthorizedException } from "@nestjs/common";
import { TokenxCallbackController } from "./tokenx-callback.controller";

describe("TokenxCallbackController", () => {
  let fiscal: { completeExternal: jest.Mock };
  let ctrl: TokenxCallbackController;

  beforeEach(() => {
    fiscal = { completeExternal: jest.fn().mockResolvedValue({}) };
    const tokenx = { callbackAuthHeader: () => "Bearer cb" };
    ctrl = new TokenxCallbackController(fiscal as any, tokenx as any);
  });

  const body = (status: number) => ({
    terminalId: "TERM-1",
    operation: "BASKET_COMPLETED",
    data: { basketID: "fr-1", status, receiptNo: 17, zNo: 3, message: "x" },
  });

  it("rejects a wrong Authorization header", async () => {
    await expect(ctrl.callback("Bearer nope", body(0))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(ctrl.callback(undefined, body(0))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(fiscal.completeExternal).not.toHaveBeenCalled();
  });

  it("marks the receipt issued with fiş and Z numbers on status 0", async () => {
    await ctrl.callback("Bearer cb", body(0));
    expect(fiscal.completeExternal).toHaveBeenCalledWith({
      providerId: "fiscal_tokenx",
      fiscalReceiptId: "fr-1",
      terminalSerial: "TERM-1",
      outcome: "issued",
      fiscalNo: "17",
      fiscalZNo: "3",
      error: undefined,
    });
  });

  it("maps 99 to cancelled and -1 to failed", async () => {
    await ctrl.callback("Bearer cb", body(99));
    await ctrl.callback("Bearer cb", body(-1));
    expect(fiscal.completeExternal.mock.calls[0][0].outcome).toBe("cancelled");
    expect(fiscal.completeExternal.mock.calls[1][0].outcome).toBe("failed");
    expect(fiscal.completeExternal.mock.calls[1][0].error).toContain("-1");
  });

  it("acknowledges lock/unlock events without touching receipts", async () => {
    await ctrl.callback("Bearer cb", {
      operation: "BASKET_LOCKED",
      data: { basketID: "fr-1" },
    });
    expect(fiscal.completeExternal).not.toHaveBeenCalled();
  });
});
