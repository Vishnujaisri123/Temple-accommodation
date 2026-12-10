import mongoose, { Schema, Document } from 'mongoose';

export interface IAccommodation extends Document {
  slug?: 'room-1' | 'room-2' | 'room-3' | 'hall';
  name: string;
  type: 'PRIVATE_ROOM' | 'HALL';
  description: string;
  capacity: {
    adults: number;
    children: number;
  };
  pricePerDay: number;
  bathroomType: string;
  amenities: string[];
  coverImage?: string;
  images: string[];
  active: boolean;
  lockVersion?: number;
}

const accommodationSchema = new Schema({
  slug: { type: String, enum: ['room-1', 'room-2', 'room-3', 'hall'], sparse: true },
  name: { type: String, required: true },
  type: { type: String, enum: ['PRIVATE_ROOM', 'HALL'], required: true },
  description: { type: String, required: true },
  capacity: {
    adults: { type: Number, required: true },
    children: { type: Number, required: true }
  },
  pricePerDay: { type: Number, required: true },
  bathroomType: { type: String, required: true },
  amenities: [{ type: String }],
  coverImage: { type: String },
  images: [{ type: String }],
  active: { type: Boolean, default: true },
  lockVersion: { type: Number, default: 0 }
}, { timestamps: true });

accommodationSchema.index({ active: 1 });

export const Accommodation = mongoose.model<IAccommodation>('Accommodation', accommodationSchema);
