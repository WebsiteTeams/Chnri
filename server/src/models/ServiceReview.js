const mongoose = require('mongoose');

// A customer's review of a completed home booking, or of a professional they enquired with.
const serviceReviewSchema = new mongoose.Schema(
  {
    division: { type: String, enum: ['professional', 'home'], required: true },
    booking: { type: mongoose.Schema.Types.ObjectId, ref: 'ServiceBooking' },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead' },
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    professional: { type: mongoose.Schema.Types.ObjectId, ref: 'ProfessionalProfile' },
    business: { type: mongoose.Schema.Types.ObjectId, ref: 'HomeServiceBusiness' },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, trim: true, maxlength: 100 },
    comment: { type: String, trim: true, maxlength: 1500 },
    providerReply: { text: { type: String, trim: true, maxlength: 1000 }, at: { type: Date } },
    status: { type: String, enum: ['visible', 'hidden'], default: 'visible' },
    hiddenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    hiddenReason: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true }
);

serviceReviewSchema.index({ customer: 1, booking: 1 }, { unique: true, partialFilterExpression: { booking: { $type: 'objectId' } } });
serviceReviewSchema.index({ customer: 1, lead: 1 }, { unique: true, partialFilterExpression: { lead: { $type: 'objectId' } } });
serviceReviewSchema.index({ professional: 1, status: 1, createdAt: -1 });
serviceReviewSchema.index({ business: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('ServiceReview', serviceReviewSchema);
