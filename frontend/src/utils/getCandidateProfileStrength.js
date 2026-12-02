export function getCandidateProfileStrength({
  name, experiences = [], qualifications = [], personalInfo = {},
}) {
  const has = (items, predicate) => Array.isArray(items) && items.some(predicate);
  const info = personalInfo || {};
  return Number(Boolean(name)) * 10
    + Number(has(experiences, item => item?.jobTitle || item?.companyName)) * 15
    + Number(has(qualifications, item => item?.degree || item?.universityName)) * 15
    + Number(has(info.skills, item => item?.skillName)) * 15
    + Number(has(info.languages, item => item?.lname)) * 10
    + Number(has(info.projects, item => item?.projectName)) * 10
    + Number(has(info.interest, Boolean)) * 10
    + Number(has(info.certifications, item => item?.certificateName)) * 10
    + Number(Boolean(info.declaration)) * 5;
}
