import mongoose, { Schema, Document } from 'mongoose';

export interface IMediaAsset extends Document {
  filename: string;
  contentType: 'image/jpeg' | 'image/png' | 'image/webp';
  data: Buffer;
  sizeBytes: number;
  uploadedBy: string;
}

const mediaAssetSchema = new Schema(
  {
    filename: { type: String, required: true },
    contentType: {
      type: String,
      enum: ['image/jpeg', 'image/png', 'image/webp'],
      required: true
    },
    data: { type: Buffer, required: true },
    sizeBytes: { type: Number, required: true },
    uploadedBy: { type: String, required: true }
  },
  { timestamps: true }
);

export const MediaAsset = mongoose.model<IMediaAsset>('MediaAsset', mediaAssetSchema);
