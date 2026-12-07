"use server";

import { Prisma } from "@prisma/client";
import { ActionError, requireSession } from "@/lib/permissions";
import {
  offerShift,
  claimShift,
  withdrawOffer,
  approveClaim,
  denyClaim,
  cancelOffer,
} from "@/lib/services/shift-swaps";

type Result = { error?: string };

function isUnique(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function fail(error: unknown, fallback: string): Result {
  if (error instanceof ActionError) return { error: error.message };
  if (isUnique(error)) return { error: fallback };
  console.error(error);
  return { error: fallback };
}

export async function offerShiftAction(_prev: Result | null, formData: FormData): Promise<Result> {
  try {
    const actor = await requireSession();
    const companyId = String(formData.get("companyId") ?? "");
    await offerShift(actor.id, companyId, String(formData.get("shiftId") ?? ""));
    return {};
  } catch (error) {
    return fail(error, "Could not offer that shift.");
  }
}

export async function claimShiftAction(_prev: Result | null, formData: FormData): Promise<Result> {
  try {
    const actor = await requireSession();
    const companyId = String(formData.get("companyId") ?? "");
    await claimShift(actor.id, companyId, String(formData.get("shiftId") ?? ""));
    return {};
  } catch (error) {
    return fail(error, "Could not request that shift.");
  }
}

export async function withdrawOfferAction(_prev: Result | null, formData: FormData): Promise<Result> {
  try {
    const actor = await requireSession();
    const companyId = String(formData.get("companyId") ?? "");
    await withdrawOffer(actor.id, companyId, String(formData.get("offerId") ?? ""));
    return {};
  } catch (error) {
    return fail(error, "Could not withdraw that offer.");
  }
}

export async function approveClaimAction(_prev: Result | null, formData: FormData): Promise<Result> {
  try {
    const actor = await requireSession();
    const companyId = String(formData.get("companyId") ?? "");
    await approveClaim(actor.id, companyId, String(formData.get("claimId") ?? ""));
    return {};
  } catch (error) {
    return fail(error, "Could not approve that request.");
  }
}

export async function denyClaimAction(_prev: Result | null, formData: FormData): Promise<Result> {
  try {
    const actor = await requireSession();
    const companyId = String(formData.get("companyId") ?? "");
    await denyClaim(actor.id, companyId, String(formData.get("claimId") ?? ""));
    return {};
  } catch (error) {
    return fail(error, "Could not deny that request.");
  }
}

export async function cancelOfferAction(_prev: Result | null, formData: FormData): Promise<Result> {
  try {
    const actor = await requireSession();
    const companyId = String(formData.get("companyId") ?? "");
    await cancelOffer(actor.id, companyId, String(formData.get("offerId") ?? ""));
    return {};
  } catch (error) {
    return fail(error, "Could not cancel that offer.");
  }
}
