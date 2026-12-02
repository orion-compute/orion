const { expect } = require("chai");
const { ethers, network } = require("hardhat");

const ACC = "0xf49faf2199d49a6f09a59a00201aaaa1990b4a44";
const ACC2 = "0x1111111111111111111111111111111111111111";
const U = (n) => BigInt(Math.round(n * 1e6));
const later = async (s) => { await network.provider.send("evm_increaseTime", [s]); await network.provider.send("evm_mine"); };
const H = ethers.id("receipts");

describe("OrionVault (non-custodial)", () => {
  let usd, vault, admin, node, alice, bob, treasury, buyback, va;
  beforeEach(async () => {
    [admin, node, alice, bob, treasury, buyback] = await ethers.getSigners();
    usd = await (await ethers.getContractFactory("TestUSD")).deploy();
    vault = await (await ethers.getContractFactory("OrionVault")).deploy(await usd.getAddress(), admin.address, node.address, treasury.address, buyback.address, 3000, U(5));
    va = await vault.getAddress();
    await usd.mint(alice.address, U(100)); await usd.mint(bob.address, U(100));
    await usd.connect(alice).approve(va, U(100)); await usd.connect(bob).approve(va, U(100));
  });

  it("deposit credits the account, first depositor is the payer", async () => {
    await expect(vault.connect(alice).deposit(ACC, U(10))).to.emit(vault, "Deposit").withArgs(ACC, alice.address, U(10));
    await vault.connect(bob).deposit(ACC, U(2));
    const a = await vault.accounts(ACC);
    expect(a.balance).to.equal(U(12)); expect(a.payer).to.equal(alice.address);
    expect(await vault.totalBalance()).to.equal(U(12));
  });

  it("refuses zero amount, zero account, missing approval", async () => {
    await expect(vault.connect(alice).deposit(ACC, 0)).to.be.revertedWithCustomError(vault, "ZeroAmount");
    await expect(vault.connect(alice).deposit("0x" + "00".repeat(20), 1)).to.be.revertedWithCustomError(vault, "ZeroAccount");
    await usd.connect(alice).approve(va, 0);
    await expect(vault.connect(alice).deposit(ACC, 1)).to.be.reverted;
  });

  it("admin has no way to take user funds", async () => {
    await vault.connect(alice).deposit(ACC, U(10));
    const fns = vault.interface.fragments.filter((f) => f.type === "function").map((f) => f.name);
    expect(fns).to.not.include("withdraw");
    expect(fns).to.not.include("sweep");
    await expect(vault.connect(admin).settle(ACC, U(1), H)).to.be.revertedWithCustomError(vault, "NotNode");
    await expect(vault.connect(admin).refund(ACC)).to.be.revertedWithCustomError(vault, "NotPayer");
    await expect(vault.connect(admin).requestRefund(ACC, U(1))).to.be.revertedWithCustomError(vault, "NotPayer");
  });

  it("node settles used compute and splits 30/70 to treasury and buyback", async () => {
    await vault.connect(alice).deposit(ACC, U(10));
    await expect(vault.connect(node).settle(ACC, U(1), H)).to.emit(vault, "Settle").withArgs(ACC, U(1), U(0.3), U(0.7), H);
    expect(await usd.balanceOf(treasury.address)).to.equal(U(0.3));
    expect(await usd.balanceOf(buyback.address)).to.equal(U(0.7));
    expect((await vault.accounts(ACC)).balance).to.equal(U(9));
    expect(await vault.totalToBuyback()).to.equal(U(0.7));
  });

  it("node cannot settle more than the balance or the daily cap", async () => {
    await vault.connect(alice).deposit(ACC, U(20));
    await expect(vault.connect(node).settle(ACC, U(21), H)).to.be.revertedWithCustomError(vault, "OverBalance");
    await vault.connect(node).settle(ACC, U(4), H);
    await expect(vault.connect(node).settle(ACC, U(1.5), H)).to.be.revertedWithCustomError(vault, "OverDailyCap");
    await later(86400);
    await vault.connect(node).settle(ACC, U(5), H);
    expect((await vault.accounts(ACC)).balance).to.equal(U(11));
  });

  it("payer refunds the unused balance after the delay; nobody else can", async () => {
    await vault.connect(alice).deposit(ACC, U(10));
    await expect(vault.connect(bob).requestRefund(ACC, U(5))).to.be.revertedWithCustomError(vault, "NotPayer");
    await vault.connect(alice).requestRefund(ACC, ethers.MaxUint256);
    await expect(vault.connect(alice).refund(ACC)).to.be.revertedWithCustomError(vault, "TooEarly");
    await vault.connect(node).settle(ACC, U(1), H);                  // last seconds settled inside the window
    await later(600);
    const before = await usd.balanceOf(alice.address);
    await expect(vault.connect(alice).refund(ACC)).to.emit(vault, "Refund").withArgs(ACC, alice.address, U(9));
    expect((await usd.balanceOf(alice.address)) - before).to.equal(U(9));
    expect((await vault.accounts(ACC)).balance).to.equal(0);
    expect(await vault.totalBalance()).to.equal(0);
    await expect(vault.connect(alice).refund(ACC)).to.be.revertedWithCustomError(vault, "NoRefund");
  });

  it("payer can hand refund rights over", async () => {
    await vault.connect(alice).deposit(ACC, U(3));
    await vault.connect(alice).setPayer(ACC, bob.address);
    await vault.connect(bob).requestRefund(ACC, U(3)); await later(600);
    await vault.connect(bob).refund(ACC);
    expect(await usd.balanceOf(bob.address)).to.equal(U(103));
  });

  it("a new node only takes effect after 2 days", async () => {
    await expect(vault.connect(bob).proposeNode(bob.address)).to.be.revertedWithCustomError(vault, "NotAdmin");
    await vault.proposeNode(bob.address);
    await expect(vault.acceptNode()).to.be.revertedWithCustomError(vault, "TooEarly");
    await later(2 * 86400);
    await vault.acceptNode();
    expect(await vault.node()).to.equal(bob.address);
  });

  it("tokens held always cover every balance", async () => {
    await vault.connect(alice).deposit(ACC, U(7)); await vault.connect(bob).deposit(ACC2, U(4));
    await vault.connect(node).settleMany([ACC, ACC2], [U(1), U(2)], [H, H]);
    expect(await usd.balanceOf(va)).to.equal(await vault.totalBalance());
    expect(await vault.totalBalance()).to.equal(U(8));
  });
});
