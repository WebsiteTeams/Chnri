const mongoose = require('mongoose');

// A picture in the home page's hero slideshow. Shown in `position` order while
// `active`; the page keeps its built-in picture when there is none.
const homeBannerSchema = new mongoose.Schema(
  {
    image: { type: String, required: true, trim: true, maxlength: 1000 },
    position: { type: Number, default: 0 },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('HomeBanner', homeBannerSchema);
