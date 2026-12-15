const { Schema, model } = require('mongoose');
const { ObjectId } = Schema.Types;

const attendanceConfigurationSchema = new Schema({
  college: { type: ObjectId, ref: 'College', required: true, index: true },
  name: { type: String, trim: true, default: 'Batch' },
  scope: { type: String, trim: true, default: '' },
  batchKey: { type: String, trim: true, default: '', index: true },
  batchIds: { type: [ObjectId], ref: 'Batch', default: [], index: true },
  config: { type: Schema.Types.Mixed, default: {} },
  createdBy: { type: ObjectId, ref: 'User', default: null },
  updatedBy: { type: ObjectId, ref: 'User', default: null },
}, { timestamps: true });

attendanceConfigurationSchema.index({ college: 1, batchKey: 1 }, { unique: true });

module.exports = model('AttendanceConfiguration', attendanceConfigurationSchema);
