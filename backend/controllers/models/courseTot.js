const { Schema, model } = require('mongoose');
const { ObjectId } = Schema.Types;

const totQuestionSchema = new Schema(
  {
    question: { type: String, trim: true, default: '' },
    options: { type: [String], default: [] },
    correctIndex: { type: Number, default: 0 },
    marks: { type: Number, default: 1 },
  },
  { _id: true }
);

const courseTotSchema = new Schema(
  {
    college: { type: ObjectId, ref: 'College', required: true, index: true },
    course: { type: ObjectId, ref: 'courses', required: true, index: true },
    name: { type: String, trim: true, required: true },
    totTrainingMethod: { type: String, trim: true, default: '' },
    totPassPercentage: { type: Number, default: 40 },
    totMaxAttempts: { type: Number, default: 3 },
    totQuestionBank: { type: [totQuestionSchema], default: [] },
    createdBy: { type: ObjectId, ref: 'User', default: null },
    isDeleted: { type: Boolean, default: false, index: true },
    status: { type: Boolean, default: true },
  },
  { timestamps: true }
);

courseTotSchema.index({ college: 1, course: 1, isDeleted: 1, name: 1 });

module.exports = model('CourseTot', courseTotSchema);
