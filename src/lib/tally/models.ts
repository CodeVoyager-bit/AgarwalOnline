import mongoose, { Schema } from "mongoose";

/**
 * One row someone typed or uploaded in a sheet of the Tally portal (sheets.ts says what a sheet is). Rows are kept
 * one by one, so two people can work in a sheet at once. Once an entry has gone in a file its rows no longer
 * change, and the first of them holds the entry exactly as the file has it.
 */
const rowSchema = new Schema(
  {
    sheet: { type: String, required: true },
    /** Where it stands in the sheet; a row put between two others gets a number between theirs. */
    at: { type: Number, required: true },
    cells: { type: Schema.Types.Mixed, required: true },
    by: { type: Schema.Types.ObjectId, ref: "User", required: true },
    tally: { fileAt: Date, voucher: Schema.Types.Mixed },
  },
  { timestamps: true, strict: "throw" },
);
rowSchema.index({ sheet: 1, at: 1 });
rowSchema.index({ "tally.fileAt": 1 }, { sparse: true });

export const TallyRow = mongoose.models.TallyRow || mongoose.model("TallyRow", rowSchema);
