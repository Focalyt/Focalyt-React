const mongoose = require('mongoose')
const { Schema, model } = require('mongoose');

const uploadCandidatesSchema = new Schema({

name:{
    type : String,
    required:true,
    trim: true
},
fatherName:{
    type: String,
    trim: true
},
college: {
    type: Schema.Types.ObjectId,
    ref: 'College',
    required: true
},
collegeName:{
    type: String,
    required: true,
    trim: true
},
contactNumber:{
    type: String,
    trim: true
},
whatsapp:{
    type: String,
    trim: true
},
email:{
    type: String,
    trim: true,
    lowercase: true
},
gender:{
    type: String,
    trim: true,
    enum: ['Male', 'Female', 'Other', 'male', 'female', 'other', '']
},
dob:{
    type: Date
},
address:{
    type: String,
    trim: true
},
highestQualification:{
    type: Schema.Types.ObjectId,
    ref: 'Qualification'
},
highestQualificationName:{
    type: String,
    trim: true
},
status:{
    type: String,
    enum: ['active', 'inactive'],
    default: 'inactive',
    trim: true
},
user: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    default: null
}


}, { timestamps: true })


module.exports = model('UploadCandidates' , uploadCandidatesSchema)
