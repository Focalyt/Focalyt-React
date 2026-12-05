import React, { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Check, Circle, Clock, CloudUpload, Eye, FileText, GraduationCap, IdCard, Info, List, RotateCw, Send, X } from 'lucide-react';
import { resolveMediaUrl } from '../../../../utils/resolveMediaUrl';
import { EmptyState } from '../Partials/CandidateExplore';
import './RequiredDocuments.css';

const extensions = ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'];
const acceptedFiles = extensions.map(extension => '.' + extension).join(',');
const dateFormat = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const fileExtension = file => String(file || '').split(/[?#]/)[0].split('.').pop().toLowerCase();
const fileSize = size => size >= 1048576 ? (size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(size / 1024)) + ' KB';

function uploadedDate(value) {
  const date = value && new Date(value);
  return date && Number.isFinite(date.getTime()) ? dateFormat.format(date) : '';
}

function DocumentRow({ doc, index, file, error, progress, busy, onSelect, onRemove, onUpload, getFileUrl }) {
  const input = useRef(null);
  const latest = doc.uploads?.[doc.uploads.length - 1];
  const status = latest?.status;
  const rejected = status === 'Rejected';
  const pending = status === 'Pending';
  const name = doc.Name || doc.name || 'Required document';
  const Icon = /aadhaar|aadhar|identity|passport/i.test(name)
    ? IdCard : /certificate|marksheet|diploma|degree|class|10th|12th/i.test(name) ? GraduationCap : FileText;
  const fileUrl = getFileUrl(latest?.fileUrl);
  const isUploading = progress !== undefined;
  const statusKind = file ? 'selected' : rejected ? 'rejected' : pending ? 'pending' : latest ? 'uploaded' : 'missing';
  const statusLabel = {
    selected: isUploading ? 'Uploading' : 'Ready to submit',
    rejected: 'Rejected', pending: 'Pending', uploaded: 'Uploaded', missing: 'Not Uploaded',
  }[statusKind];
  const StatusIcon = statusKind === 'uploaded' ? Check : statusKind === 'missing' ? Circle : Clock;

  return (
    <>
      <tr role="row" className="course-document-row">
        <td className="course-document-number" role="cell">{index + 1}</td>
        <th className="course-document-name" scope="row" role="rowheader">
          <div>
            <span className="course-document-icon"><Icon size={21} aria-hidden="true" /></span>
            <strong>{name}</strong>
          </div>
        </th>
        <td className="course-document-description" role="cell">
          {doc.description || <span aria-hidden="true">&mdash;</span>}
        </td>
        <td className="course-document-state" role="cell">
          <span className={'course-document-status is-' + statusKind}>
            <StatusIcon size={15} aria-hidden="true" />{statusLabel}
          </span>
          {statusKind === 'pending' && <span className="visually-hidden">Awaiting verification</span>}
        </td>
        <td className="course-document-action" role="cell"
          onDragOver={event => event.preventDefault()}
          onDrop={event => {
            event.preventDefault();
            if (!busy) onSelect(doc._id, event.dataTransfer.files[0]);
          }}>
          <input ref={input} className="visually-hidden" type="file" accept={acceptedFiles} tabIndex={-1}
            aria-label={'Choose file for ' + name} disabled={busy} onChange={event => {
              onSelect(doc._id, event.currentTarget.files[0]);
              event.currentTarget.value = '';
            }} />

          <div className="course-document-actions">
            {fileUrl && <a className="candidate-explore-button" href={fileUrl} target="_blank" rel="noreferrer"
              aria-label={'View ' + name}><Eye size={16} aria-hidden="true" /> View</a>}
            {file ? (
              <button type="button" className="candidate-explore-button candidate-explore-button--primary" disabled={busy}
                onClick={() => onUpload([doc])}><Send size={17} aria-hidden="true" />{isUploading ? 'Submitting…' : 'Submit'}</button>
            ) : (
              <button type="button" className={'candidate-explore-button' + (!latest ? ' candidate-explore-button--primary' : '')}
                disabled={busy} onClick={() => input.current?.click()}>
                {latest ? <RotateCw size={16} aria-hidden="true" /> : <CloudUpload size={17} aria-hidden="true" />}
                {latest ? 'Replace' : 'Upload File'}
              </button>
            )}
          </div>
        </td>
      </tr>

      {(file || error || (rejected && latest.reason)) && (
        <tr className="course-document-feedback" role="row">
          <td colSpan={5} role="cell">
            {file && (
              <div className="course-document-selection">
                <FileText size={19} aria-hidden="true" />
                <div>
                  <strong>{file.name}</strong>
                  <p>{isUploading ? (progress < 100 ? 'Uploading ' + progress + '%' : 'Saving document…') : fileSize(file.size)}</p>
                  {isUploading && <progress className="course-document-progress" max="100" value={progress} aria-label={'Uploading ' + name} />}
                </div>
                <button className="candidate-explore-button" type="button" disabled={busy}
                  onClick={() => onRemove(doc._id)} aria-label={'Remove selected file for ' + name}><X size={17} aria-hidden="true" /></button>
              </div>
            )}
            {rejected && latest.reason && <p className="course-document-error">{latest.reason}</p>}
            {error && <p className="course-document-error" role="alert">{error}</p>}
          </td>
        </tr>
      )}
    </>
  );
}

function DocumentHistory({ documents, getFileUrl }) {
  const history = useRef(null);
  useEffect(() => {
    history.current?.scrollIntoView?.({ block: 'nearest' });
  }, []);

  return (
    <section ref={history} className="course-document-history" id="course-document-history" aria-labelledby="course-document-history-title">
      <h3 id="course-document-history-title">Upload History</h3>
      {documents.filter(doc => doc.uploads?.length).map(doc => (
        <div key={doc._id}>
          <h4>{doc.Name || doc.name}</h4>
          <ul>
            {[...doc.uploads].reverse().map((upload, index) => {
              const url = getFileUrl(upload.fileUrl);
              return <li key={upload._id || index}>
                <span>{[uploadedDate(upload.uploadedAt), upload.status, upload.reason].filter(Boolean).join(' · ')}</span>
                {url && <a href={url} target="_blank" rel="noreferrer" aria-label={'View file for ' + (doc.Name || doc.name)}>View file</a>}
              </li>;
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}

function CourseDocumentUploader({ courseId }) {
  const [documents, setDocuments] = useState([]);
  const [status, setStatus] = useState('loading');
  const [files, setFiles] = useState({});
  const [errors, setErrors] = useState({});
  const [upload, setUpload] = useState(null);
  const [busy, setBusy] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const [notice, setNotice] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [showSubmission, setShowSubmission] = useState(false);
  const request = useRef(null);
  const inProgress = useRef(false);
  const backend = process.env.REACT_APP_MIPIE_BACKEND_URL;
  const bucketUrl = process.env.REACT_APP_MIPIE_BUCKET_URL;
  const localHost = typeof window !== 'undefined' && /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
  const documentBase = localHost ? (backend || 'http://localhost:8080').replace(/\/$/, '') + '/api/upload' : bucketUrl;
  const endpoint = backend + '/candidate/reqDocs/' + courseId;
  const getFileUrl = value => resolveMediaUrl(documentBase, value);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    axios.get(endpoint, { headers: { 'x-auth': localStorage.getItem('token') }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(data?.mergedDocs)) {
          setStatus('error');
          return;
        }
        setDocuments(data.mergedDocs);
        setStatus('ready');
      }).catch(() => {
        if (!controller.signal.aborted) setStatus('error');
      });
    return () => controller.abort();
  }, [endpoint]);

  const setFile = (docId, file) => {
    if (!file || inProgress.current) return;
    const valid = extensions.includes(fileExtension(file.name));
    setErrors(current => ({ ...current, [docId]: valid ? '' : 'Choose a PDF, DOC, DOCX, JPG or PNG file.' }));
    if (valid) {
      setShowSubmission(false);
      setFiles(current => ({ ...current, [docId]: file }));
    }
  };

  const removeFile = docId => {
    setFiles(current => {
      const next = { ...current };
      delete next[docId];
      return next;
    });
    setErrors(current => ({ ...current, [docId]: '' }));
  };

  const uploadFiles = async selected => {
    if (inProgress.current || !request.current) return;
    const signal = request.current.signal;
    const headers = { 'x-auth': localStorage.getItem('token') };
    inProgress.current = true;
    setBusy(true);
    setShowSubmission(false);
    setRefreshError(false);
    setNotice('');
    let successes = 0;

    try {
      // Keep writes sequential because each upload appends to the same application.
      for (const doc of selected) {
        if (!files[doc._id] || signal.aborted) continue;
        setUpload({ id: doc._id, progress: 0 });
        setErrors(current => ({ ...current, [doc._id]: '' }));
        const form = new FormData();
        form.append('file', files[doc._id]);
        form.append('docsName', doc.Name || doc.name);
        form.append('courseId', courseId);
        form.append('docsId', doc._id);

        try {
          const { data } = await axios.post(endpoint, form, {
            headers, signal,
            onUploadProgress: ({ loaded, total }) => {
              if (total && !signal.aborted) {
                const progress = Math.min(100, Math.round(loaded * 100 / total));
                setUpload(current => current?.id === doc._id ? { ...current, progress } : current);
              }
            },
          });
          if (signal.aborted) return;
          if (!data?.status) throw new Error(data?.message || 'The upload could not be completed.');
          if (Array.isArray(data.data?.uploadedDocs)) {
            const uploads = data.data.uploadedDocs.filter(item => String(item.docsId) === String(doc._id));
            setDocuments(current => current.map(item => item._id === doc._id ? { ...item, uploads } : item));
          }
          removeFile(doc._id);
          successes += 1;
        } catch (error) {
          if (signal.aborted) return;
          setErrors(current => ({ ...current, [doc._id]: error.response?.data?.message || 'Upload failed. Try again.' }));
        }
      }

      if (successes && !signal.aborted) {
        setNotice(successes === 1 ? 'Document uploaded for review.' : successes + ' documents uploaded for review.');
        try {
          const { data } = await axios.get(endpoint, { headers, signal });
          if (!signal.aborted && Array.isArray(data?.mergedDocs)) setDocuments(data.mergedDocs);
        } catch {
          if (!signal.aborted) setRefreshError(true);
        }
      }
    } finally {
      inProgress.current = false;
      if (!signal.aborted) {
        setUpload(null);
        setBusy(false);
      }
    }
  };

  const uploaded = documents.filter(doc => doc.uploads?.length && doc.uploads[doc.uploads.length - 1].status !== 'Rejected').length;
  const percentage = documents.length ? Math.round(uploaded * 100 / documents.length) : 0;
  const selected = documents.filter(doc => files[doc._id]);
  const awaitingReview = documents.some(doc => doc.uploads?.[doc.uploads.length - 1]?.status === 'Pending');
  const submitDocuments = () => {
    if (selected.length > 0) {
      uploadFiles(selected);
    } else if (uploaded > 0) {
      // The upload endpoint already sends each saved document for review.
      setShowSubmission(true);
    }
  };

  return (
    <section className="course-document-uploader" aria-labelledby="course-uploader-title">
      <header className="course-uploader-banner">
        <span className="course-uploader-banner-icon"><CloudUpload size={29} aria-hidden="true" /></span>
        <div>
          <h2 id="course-uploader-title">Document Upload</h2>
          <p>Upload and manage the required documents for your course application.</p>
        </div>
        <span className="course-uploader-banner-art" aria-hidden="true"><FileText size={74} /><CloudUpload size={40} /></span>
      </header>

      {documents.length > 0 && (
        <div className="course-uploader-completion">
          <div className="course-uploader-ring" style={{ '--document-completion': percentage + '%' }}>
            <strong>{percentage}%</strong>
          </div>
          <div><h3>Documents Completed</h3><p>{uploaded} of {documents.length} documents uploaded</p></div>
          <progress className="course-document-progress" max={documents.length} value={uploaded} aria-label="Documents completed" />
          <span className="course-uploader-total"><FileText size={17} aria-hidden="true" />{documents.length} Documents Total</span>
        </div>
      )}

      {notice && <p className="course-uploader-notice" role="status">{notice}</p>}
      {refreshError && <p className="course-document-error" role="alert">The latest document status could not be refreshed.</p>}
      {status === 'loading' && <p role="status">Loading required documents…</p>}
      {status === 'error' && <EmptyState title="Could not load required documents" />}
      {status === 'ready' && documents.length === 0 && <EmptyState title="No documents required for this course" />}

      {documents.length > 0 && (
        <div className="course-uploader-list">
          <table className="course-document-table" aria-label="Required documents" role="table">
            <thead role="rowgroup"><tr role="row">
              <th scope="col" role="columnheader">#</th>
              <th scope="col" role="columnheader">Required Document</th>
              <th scope="col" role="columnheader">Description</th>
              <th scope="col" role="columnheader">Status</th>
              <th scope="col" role="columnheader">Action</th>
            </tr></thead>
            <tbody role="rowgroup">
              {documents.map((doc, index) => (
                <DocumentRow key={doc._id} doc={doc} index={index} file={files[doc._id]} error={errors[doc._id]}
                  progress={upload?.id === doc._id ? upload.progress : undefined} busy={busy}
                  onSelect={setFile} onRemove={removeFile} onUpload={uploadFiles} getFileUrl={getFileUrl} />
              ))}
            </tbody>
          </table>

          <footer className="course-uploader-footer">
            <p><Info size={17} aria-hidden="true" /><span>PDF, DOC, DOCX, JPG and PNG accepted</span></p>
            <div>
              <button type="button" className="candidate-explore-button" disabled={!documents.some(doc => doc.uploads?.length)}
                aria-expanded={showHistory} aria-controls={showHistory ? 'course-document-history' : undefined}
                onClick={() => setShowHistory(value => !value)}>
                <List size={17} aria-hidden="true" />{showHistory ? 'Hide Upload History' : 'View All Documents'}
              </button>
              <button type="button" className="candidate-explore-button candidate-explore-button--primary"
                disabled={busy || (selected.length === 0 && uploaded === 0)} onClick={submitDocuments}>
                <Send size={17} aria-hidden="true" />{busy ? 'Submitting…' : 'Submit Documents'}
              </button>
              {selected.length > 0 && <button type="button" className="candidate-explore-button" disabled={busy}
                onClick={() => { setFiles({}); setErrors({}); }}>Clear Selection</button>}
            </div>
            {showSubmission && (
              <p className="course-uploader-submission" role="status">
                <Check size={17} aria-hidden="true" />
                {awaitingReview ? 'Your uploaded documents are saved. Pending documents are awaiting verification.' : 'Your uploaded documents are saved.'}
              </p>
            )}
          </footer>
        </div>
      )}

      {showHistory && <DocumentHistory documents={documents} getFileUrl={getFileUrl} />}
    </section>
  );
}

export default function RequiredDocuments() {
  const { courseId } = useParams();
  return <CourseDocumentUploader key={courseId} courseId={courseId} />;
}
