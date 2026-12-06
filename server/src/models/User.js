import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { env } from '../config/env.js';
import { permissionsFor } from '../constants/permissions.js';
import { assetSchema } from './shared.js';

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, trim: true, lowercase: true, minlength: 3, maxlength: 50, unique: true },
    // Login ID. Sparse so accounts created before emails existed stay valid until one is added.
    email: { type: String, trim: true, lowercase: true, maxlength: 254, unique: true, sparse: true },
    fullName: { type: String, trim: true, maxlength: 80, default: '' },
    password: { type: String, required: true, minlength: 8, select: false },
    isActive: { type: Boolean, default: true },
    avatar: { type: assetSchema, default: () => ({}) },
    passwordChangedAt: { type: Date },
    lastLoginAt: { type: Date },
    /** Last authenticated request, written at most once a minute per user. */
    lastSeenAt: { type: Date },
  },
  {
    timestamps: true,
    toJSON: {
      transform: (_doc, ret) => {
        delete ret.password;
        delete ret.__v;
        ret.avatar = { url: ret.avatar?.url ?? '' };
        delete ret.role; // Left over on accounts from before roles were removed.
        ret.permissions = permissionsFor();
        ret.displayName = ret.fullName || ret.username;
        return ret;
      },
    },
  },
);

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, env.BCRYPT_SALT_ROUNDS);
  if (!this.isNew) this.passwordChangedAt = new Date();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

/** Name shown on bills ("Bill by") and in histories. */
export const displayNameOf = (user) => user?.fullName || user?.username || '';

export const User = mongoose.model('User', userSchema);
