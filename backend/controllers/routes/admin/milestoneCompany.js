const express = require('express');
const mongoose = require('mongoose');
const { isAdmin } = require('../../../helpers');
const { Company } = require('../../models');
const CompanyMilestone = require('../../models/companyMilestone');
const CompanyStatus = require('../../models/companyStatus');

const router = express.Router();
router.use(isAdmin);

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function cleanText(value, max) {
  return String(value || '').trim().slice(0, max);
}

function validId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

const catalogQuery = { company: null };

async function nextIndex() {
  const latest = await CompanyMilestone.findOne(catalogQuery).sort('-index').select('index').lean();
  return latest ? Number(latest.index) + 1 : 0;
}

async function findCatalogMilestone(id) {
  if (!validId(id)) return null;
  return CompanyMilestone.findOne({ _id: id, ...catalogQuery });
}

router.get('/', async (req, res) => {
  try {
    const [milestones, companies] = await Promise.all([
      CompanyMilestone.find(catalogQuery).populate('companies', 'name').sort({ index: 1, createdAt: 1 }).lean(),
      Company.find({ isDeleted: { $ne: true } }).select('_id name').sort({ name: 1 }).lean(),
    ]);
    return res.render(`${req.vPath}/admin/statuses/milestoneCompany`, {
      menu: 'milestoneCompany',
      milestones,
      companies,
    });
  } catch (err) {
    console.error('Error fetching company milestones:', err);
    req.flash('error', err.message || 'Something went wrong!');
    return res.redirect('back');
  }
});

router.post('/add', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    const description = cleanText(req.body.description, 300);
    if (!title) return res.status(400).json({ success: false, message: 'Milestone name is required' });
    const duplicate = await CompanyMilestone.findOne({
      ...catalogQuery,
      title: new RegExp(`^${escapeRegex(title)}$`, 'i'),
    }).select('_id');
    if (duplicate) return res.status(400).json({ success: false, message: 'A milestone with this name already exists' });
    const data = await CompanyMilestone.create({
      title,
      description,
      index: await nextIndex(),
      company: null,
      companies: [],
      submilestones: [],
    });
    return res.status(201).json({ success: true, message: 'Milestone created successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to create milestone' });
  }
});

router.put('/edit/:id', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    const description = cleanText(req.body.description, 300);
    if (!title) return res.status(400).json({ success: false, message: 'Milestone name is required' });
    const duplicate = await CompanyMilestone.findOne({
      ...catalogQuery,
      _id: { $ne: req.params.id },
      title: new RegExp(`^${escapeRegex(title)}$`, 'i'),
    }).select('_id');
    if (duplicate) return res.status(400).json({ success: false, message: 'A milestone with this name already exists' });
    const milestone = await findCatalogMilestone(req.params.id);
    if (!milestone) return res.status(404).json({ success: false, message: 'Milestone not found' });
    milestone.title = title;
    milestone.description = description;
    const data = await milestone.save();
    return res.status(200).json({ success: true, message: 'Milestone updated successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to update milestone' });
  }
});

router.put('/:id/companies', async (req, res) => {
  try {
    const milestone = await findCatalogMilestone(req.params.id);
    if (!milestone) return res.status(404).json({ success: false, message: 'Milestone not found' });
    const ids = [...new Set((req.body.companies || []).map(String))].filter(validId);
    const found = await Company.find({ _id: { $in: ids }, isDeleted: { $ne: true } }).select('_id');
    if (found.length !== ids.length) return res.status(400).json({ success: false, message: 'One of the selected companies was not found' });
    milestone.companies = found.map((company) => company._id);
    await milestone.save();
    return res.status(200).json({ success: true, message: 'Companies attached' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to attach companies' });
  }
});

router.delete('/delete/:id', async (req, res) => {
  try {
    const removed = await CompanyMilestone.findOneAndDelete({ _id: req.params.id, ...catalogQuery });
    if (!removed) return res.status(404).json({ success: false, message: 'Milestone not found' });
    await CompanyStatus.updateMany({ milestone: removed._id }, { $set: { milestone: null } });
    const remaining = await CompanyMilestone.find(catalogQuery).sort({ index: 1, createdAt: 1 });
    for (let i = 0; i < remaining.length; i++) {
      remaining[i].index = i;
      await remaining[i].save();
    }
    return res.status(200).json({ success: true, message: 'Milestone deleted successfully' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to delete milestone' });
  }
});

router.put('/reorder', async (req, res) => {
  try {
    const milestoneOrder = req.body.milestoneOrder;
    if (!Array.isArray(milestoneOrder) || !milestoneOrder.length) {
      return res.status(400).json({ success: false, message: 'Invalid milestone order' });
    }
    const ids = milestoneOrder.map((item) => item._id).filter(validId);
    const owned = await CompanyMilestone.find({ _id: { $in: ids }, ...catalogQuery }).select('_id');
    if (owned.length !== ids.length) {
      return res.status(400).json({ success: false, message: 'One of these milestones was not found' });
    }
    await Promise.all(milestoneOrder.map((item, position) => (
      CompanyMilestone.updateOne({ _id: item._id, ...catalogQuery }, { $set: { index: position } })
    )));
    return res.status(200).json({ success: true, message: 'Milestone order updated' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to reorder milestones' });
  }
});

router.post('/:milestoneId/submilestone', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    const description = cleanText(req.body.description, 300);
    if (!title) return res.status(400).json({ success: false, message: 'Sub-milestone name is required' });
    const milestone = await findCatalogMilestone(req.params.milestoneId);
    if (!milestone) return res.status(404).json({ success: false, message: 'Milestone not found' });
    milestone.submilestones.push({ title, description });
    const data = await milestone.save();
    return res.status(201).json({ success: true, message: 'Sub-milestone created successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to add sub-milestone' });
  }
});

router.put('/:milestoneId/submilestone/:submilestoneId', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    if (!title) return res.status(400).json({ success: false, message: 'Sub-milestone name is required' });
    const milestone = await findCatalogMilestone(req.params.milestoneId);
    const submilestone = milestone && milestone.submilestones.id(req.params.submilestoneId);
    if (!submilestone) return res.status(404).json({ success: false, message: 'Sub-milestone not found' });
    submilestone.title = title;
    submilestone.description = cleanText(req.body.description, 300);
    const data = await milestone.save();
    return res.status(200).json({ success: true, message: 'Sub-milestone updated successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to update sub-milestone' });
  }
});

router.delete('/deleteSubMilestone/:milestoneId/submilestone/:submilestoneId', async (req, res) => {
  try {
    const milestone = await findCatalogMilestone(req.params.milestoneId);
    const submilestone = milestone && milestone.submilestones.id(req.params.submilestoneId);
    if (!submilestone) return res.status(404).json({ success: false, message: 'Sub-milestone not found' });
    submilestone.deleteOne();
    await milestone.save();
    return res.status(200).json({ success: true, message: 'Sub-milestone deleted successfully' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to delete sub-milestone' });
  }
});

module.exports = router;