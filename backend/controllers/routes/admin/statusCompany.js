const express = require('express');
const mongoose = require('mongoose');
const { isAdmin } = require('../../../helpers');
const { Company } = require('../../models');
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
  const latest = await CompanyStatus.findOne(catalogQuery).sort('-index').select('index').lean();
  return latest ? Number(latest.index) + 1 : 0;
}

async function findCatalogStatus(id) {
  if (!validId(id)) return null;
  return CompanyStatus.findOne({ _id: id, ...catalogQuery });
}

router.get('/', async (req, res) => {
  try {
    const [statuses, companies] = await Promise.all([
      CompanyStatus.find(catalogQuery).populate('companies', 'name').sort({ index: 1, createdAt: 1 }).lean(),
      Company.find({ isDeleted: { $ne: true } }).select('_id name').sort({ name: 1 }).lean(),
    ]);
    return res.render(`${req.vPath}/admin/statuses/statusCompany`, {
      menu: 'statusCompany',
      statuses,
      companies,
    });
  } catch (err) {
    console.error('Error fetching company statuses:', err);
    req.flash('error', err.message || 'Something went wrong!');
    return res.redirect('back');
  }
});

router.post('/add', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    const description = cleanText(req.body.description, 300);
    if (!title) return res.status(400).json({ success: false, message: 'Status name is required' });
    const duplicate = await CompanyStatus.findOne({
      ...catalogQuery,
      title: new RegExp(`^${escapeRegex(title)}$`, 'i'),
    }).select('_id');
    if (duplicate) return res.status(400).json({ success: false, message: 'A status with this name already exists' });
    const data = await CompanyStatus.create({
      title,
      description,
      index: await nextIndex(),
      company: null,
      companies: [],
      substatuses: [],
    });
    return res.status(201).json({ success: true, message: 'Status created successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to create status' });
  }
});

router.put('/edit/:id', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    const description = cleanText(req.body.description, 300);
    if (!title) return res.status(400).json({ success: false, message: 'Status name is required' });
    const duplicate = await CompanyStatus.findOne({
      ...catalogQuery,
      _id: { $ne: req.params.id },
      title: new RegExp(`^${escapeRegex(title)}$`, 'i'),
    }).select('_id');
    if (duplicate) return res.status(400).json({ success: false, message: 'A status with this name already exists' });
    const status = await findCatalogStatus(req.params.id);
    if (!status) return res.status(404).json({ success: false, message: 'Status not found' });
    status.title = title;
    status.description = description;
    const data = await status.save();
    return res.status(200).json({ success: true, message: 'Status updated successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to update status' });
  }
});

router.put('/:id/companies', async (req, res) => {
  try {
    const status = await findCatalogStatus(req.params.id);
    if (!status) return res.status(404).json({ success: false, message: 'Status not found' });
    const ids = [...new Set((req.body.companies || []).map(String))].filter(validId);
    const found = await Company.find({ _id: { $in: ids }, isDeleted: { $ne: true } }).select('_id');
    if (found.length !== ids.length) return res.status(400).json({ success: false, message: 'One of the selected companies was not found' });
    status.companies = found.map((company) => company._id);
    await status.save();
    return res.status(200).json({ success: true, message: 'Companies attached' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to attach companies' });
  }
});

router.delete('/delete/:id', async (req, res) => {
  try {
    const removed = await CompanyStatus.findOneAndDelete({ _id: req.params.id, ...catalogQuery });
    if (!removed) return res.status(404).json({ success: false, message: 'Status not found' });
    const remaining = await CompanyStatus.find(catalogQuery).sort({ index: 1, createdAt: 1 });
    for (let i = 0; i < remaining.length; i++) {
      remaining[i].index = i;
      await remaining[i].save();
    }
    return res.status(200).json({ success: true, message: 'Status deleted successfully' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to delete status' });
  }
});

router.put('/reorder', async (req, res) => {
  try {
    const statusOrder = req.body.statusOrder;
    if (!Array.isArray(statusOrder) || !statusOrder.length) {
      return res.status(400).json({ success: false, message: 'Invalid status order' });
    }
    const ids = statusOrder.map((item) => item._id).filter(validId);
    const owned = await CompanyStatus.find({ _id: { $in: ids }, ...catalogQuery }).select('_id');
    if (owned.length !== ids.length) {
      return res.status(400).json({ success: false, message: 'One of these statuses was not found' });
    }
    await Promise.all(statusOrder.map((item, position) => (
      CompanyStatus.updateOne({ _id: item._id, ...catalogQuery }, { $set: { index: position } })
    )));
    return res.status(200).json({ success: true, message: 'Status order updated' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to reorder statuses' });
  }
});

router.post('/:statusId/substatus', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    const description = cleanText(req.body.description, 300);
    if (!title) return res.status(400).json({ success: false, message: 'Substatus name is required' });
    const status = await findCatalogStatus(req.params.statusId);
    if (!status) return res.status(404).json({ success: false, message: 'Status not found' });
    status.substatuses.push({
      title,
      description,
      hasRemarks: !!req.body.hasRemarks,
      hasFollowup: !!req.body.hasFollowup,
      hasAttachment: !!req.body.hasAttachment,
    });
    const data = await status.save();
    return res.status(201).json({ success: true, message: 'Substatus created successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to add substatus' });
  }
});

router.put('/:statusId/substatus/:substatusId', async (req, res) => {
  try {
    const title = cleanText(req.body.title, 80);
    if (!title) return res.status(400).json({ success: false, message: 'Substatus name is required' });
    const status = await findCatalogStatus(req.params.statusId);
    const substatus = status && status.substatuses.id(req.params.substatusId);
    if (!substatus) return res.status(404).json({ success: false, message: 'Substatus not found' });
    substatus.title = title;
    substatus.description = cleanText(req.body.description, 300);
    substatus.hasRemarks = !!req.body.hasRemarks;
    substatus.hasFollowup = !!req.body.hasFollowup;
    substatus.hasAttachment = !!req.body.hasAttachment;
    const data = await status.save();
    return res.status(200).json({ success: true, message: 'Substatus updated successfully', data });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to update substatus' });
  }
});

router.delete('/deleteSubStatus/:statusId/substatus/:substatusId', async (req, res) => {
  try {
    const status = await findCatalogStatus(req.params.statusId);
    const substatus = status && status.substatuses.id(req.params.substatusId);
    if (!substatus) return res.status(404).json({ success: false, message: 'Substatus not found' });
    substatus.deleteOne();
    await status.save();
    return res.status(200).json({ success: true, message: 'Substatus deleted successfully' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to delete substatus' });
  }
});

router.post('/default-entry', async (req, res) => {
  try {
    const { statusId, subStatusId } = req.body;
    const status = await findCatalogStatus(statusId);
    if (!status || !status.substatuses.id(subStatusId)) {
      return res.status(404).json({ success: false, message: 'Selected substatus not found' });
    }
    const catalog = await CompanyStatus.find(catalogQuery);
    await Promise.all(catalog.map((item) => {
      let changed = false;
      (item.substatuses || []).forEach((sub) => {
        const shouldBeDefault = String(item._id) === String(statusId) && String(sub._id) === String(subStatusId);
        if (sub.isDefault !== shouldBeDefault) {
          sub.isDefault = shouldBeDefault;
          changed = true;
        }
      });
      return changed ? item.save() : null;
    }));
    return res.status(200).json({ success: true, message: 'Entry status updated' });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: 'Unable to set entry status' });
  }
});

module.exports = router;
