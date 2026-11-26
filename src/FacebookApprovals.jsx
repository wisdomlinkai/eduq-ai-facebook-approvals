/**
 * Facebook Approvals - Content Approval Dashboard (Standalone)
 * 
 * Manages Facebook content approvals across multiple regions (HK, SG, Global)
 * Integrates with n8n workflow for AI-generated content and image prompts
 * 
 * Features:
 * - Cognito authentication (admin-only)
 * - Search posts by content
 * - Filter by status, region, date range
 * - View and manage post images
 * - Edit image prompts for rejected/pending posts
 * - Reset rejected posts to pending
 * - Bulk actions for multiple posts
 */

import React, { useState, useEffect, useCallback } from 'react';
import './FacebookApprovals.css';

const FACEBOOK_TABLE_ID = 'noXFuxkPOfmqwYMf';
const CUSTOM_POST_WEBHOOK = 'https://lighthouse.eduq-ai.com/webhook/dashboard/generate-custom-post';
const N8N_API_KEY = import.meta.env.VITE_N8N_API_KEY;

const FacebookApprovals = ({ onLogout }) => {
  // Data state
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  
  // Filter state
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('all');
  
  // Selection and editing state
  const [selectedPosts, setSelectedPosts] = useState(new Set());
  const [editingPost, setEditingPost] = useState(null);
  const [editedPrompt, setEditedPrompt] = useState('');
  const [editedHashtags, setEditedHashtags] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [showContentEditModal, setShowContentEditModal] = useState(false);
  const [editedMessage, setEditedMessage] = useState('');
  const [toasts, setToasts] = useState([]);
  const [actionStates, setActionStates] = useState({});
  const [savingPrompt, setSavingPrompt] = useState(false);

  // Custom post generation state
  const [customBrief, setCustomBrief] = useState('');
  const [customAudience, setCustomAudience] = useState('parents');
  const [customLanguage, setCustomLanguage] = useState('zh-HK');
  const [customPostDate, setCustomPostDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [generatingCustomPost, setGeneratingCustomPost] = useState(false);

  // Status options for filter
  const statusOptions = [
    { value: 'all', label: 'All Status' },
    { value: 'pending_content_approval', label: 'Pending Content' },
    { value: 'pending_prompt_approval', label: 'Pending Prompt' },
    { value: 'pending_image_approval', label: 'Pending Image' },
    { value: 'generating_image', label: 'Generating Image' },
    { value: 'posted', label: 'Posted' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'prompt_rejected', label: 'Prompt Rejected' },
    { value: 'image_rejected', label: 'Image Rejected' }
  ];

  // Region options
  const regionOptions = [
    { value: 'all', label: 'All Regions' },
    { value: 'HK', label: 'Hong Kong' },
    { value: 'SG', label: 'Singapore' },
    { value: 'Global', label: 'Global' }
  ];

  // Date filter options
  const dateOptions = [
    { value: 'all', label: 'All Time' },
    { value: 'today', label: 'Today' },
    { value: 'week', label: 'This Week' },
    { value: 'month', label: 'This Month' }
  ];

  // Calculate stats
  const stats = {
    pending: posts.filter(p => p.status.includes('pending') || p.status === 'generating_image').length,
    approved: posts.filter(p => p.status === 'posted').length,
    rejected: posts.filter(p => p.status.includes('reject')).length,
    posted: posts.filter(p => p.status === 'posted').length
  };

  // Fetch posts from n8n webhook API (avoids CORS issues with Data Tables API)
  const fetchPosts = useCallback(async ({ showLoading = true } = {}) => {
    try {
      if (showLoading) setLoading(true);
      const response = await fetch(`https://lighthouse.eduq-ai.com/webhook/dashboard/posts`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      if (!response.ok) throw new Error('Failed to fetch posts');
      
      const data = await response.json();
      const rows = data.rows || data.posts || [];
      setPosts(rows);
      setError(null);
      return rows;
    } catch (err) {
      setError(err.message);
      console.error('Error fetching posts:', err);
      return [];
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts]);

  // Toast notification
  const showToast = (message, type = 'success') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id));
    }, 3000);
  };

  const generateCustomPost = async (event) => {
    event.preventDefault();
    const brief = customBrief.trim();

    if (!brief) {
      showToast('Paste a topic, news item, or rough notes first.', 'error');
      return;
    }

    const audienceLabels = {
      parents: 'Hong Kong parents and students',
      schools: 'school leaders, educators, and education institutions',
      general: 'the general public and education community'
    };

    setGeneratingCustomPost(true);
    try {
      const enrichedBrief = `${brief}\n\nGeneration preferences:\n- Target audience: ${audienceLabels[customAudience]}\n- Language or format: ${customLanguage}`;
      const response = await fetch(CUSTOM_POST_WEBHOOK, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          brief: enrichedBrief,
          audience: customAudience,
          language: customLanguage,
          postDate: customPostDate,
          region: 'HK'
        })
      });

      const result = await response.json().catch(() => ({}));
      if (!response.ok || result.success === false) {
        throw new Error(result.message || result.error || 'Custom post generation failed');
      }

      setCustomBrief('');
      showToast('Draft created and added to Pending Content review.', 'success');
      await fetchPosts({ showLoading: false });
    } catch (err) {
      console.error('Error generating custom post:', err);
      showToast(err.message || 'Failed to generate custom post.', 'error');
    } finally {
      setGeneratingCustomPost(false);
    }
  };

  const setPostActionState = (postId, state) => {
    setActionStates(prev => ({ ...prev, [postId]: state }));
  };

  const clearPostActionState = (postId) => {
    setActionStates(prev => {
      const next = { ...prev };
      delete next[postId];
      return next;
    });
  };

  const wait = (milliseconds) => new Promise(resolve => {
    window.setTimeout(resolve, milliseconds);
  });

  const getPostActionEndpoint = (post, action) => {
    if (post?.status === 'pending_content_approval') {
      return `https://lighthouse.eduq-ai.com/webhook/facebook-content-approval?postId=${encodeURIComponent(post.id)}&action=${action}`;
    }
    if (post?.status === 'pending_prompt_approval') {
      return `https://lighthouse.eduq-ai.com/webhook/facebook-prompt-approval?postId=${encodeURIComponent(post.id)}&action=${action}`;
    }
    if (post?.status === 'pending_image_approval') {
      return `https://lighthouse.eduq-ai.com/webhook/facebook-image-approval?postId=${encodeURIComponent(post.id)}&action=${action}`;
    }
    return 'https://lighthouse.eduq-ai.com/webhook/dashboard/action';
  };

  const waitForPostStage = async (postId, predicate, attempts = 20) => {
    let latestPost = null;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      const rows = await fetchPosts({ showLoading: false });
      latestPost = rows.find(row => String(row.id) === String(postId)) || null;
      if (latestPost && predicate(latestPost)) return latestPost;
      await wait(1500);
    }
    return latestPost;
  };

  const runPostAction = async (postId, action) => {
    const post = posts.find(row => String(row.id) === String(postId));
    const initialStatus = post?.status || 'pending_content_approval';
    const initialMessage = action === 'approve'
      ? 'Submitting approval...'
      : action === 'reject'
        ? 'Submitting rejection...'
        : 'Resetting post...';

    setPostActionState(postId, { action, message: initialMessage });

    try {
      const endpoint = getPostActionEndpoint({ ...post, status: initialStatus }, action);
      const isDashboardAction = endpoint.endsWith('/dashboard/action');
      const request = isDashboardAction
        ? fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, postId })
        })
        : fetch(endpoint, { method: 'GET' });
      const response = await request;

      if (!response.ok) throw new Error(`${action} failed`);

      if (action === 'approve') {
        const progressMessage = initialStatus === 'pending_image_approval'
          ? 'Image approved. Publishing post...'
          : initialStatus === 'pending_prompt_approval'
            ? 'Prompt approved. Generating a new image...'
            : 'Content approved. Preparing the image prompt...';
        setPostActionState(postId, { action, message: progressMessage });

        const updatedPost = await waitForPostStage(postId, currentPost => {
          if (initialStatus === 'pending_image_approval') return currentPost.status === 'posted';
          if (initialStatus === 'pending_prompt_approval') {
            return currentPost.status === 'pending_image_approval';
          }
          return currentPost.status === 'pending_prompt_approval';
        });

        if (initialStatus === 'pending_image_approval' && updatedPost?.status === 'posted') {
          showToast('Image approved and post published.', 'success');
        } else if (initialStatus === 'pending_prompt_approval' && updatedPost?.status === 'pending_image_approval') {
          showToast('New image generated. Ready for image approval.', 'success');
        } else if (initialStatus === 'pending_content_approval' && updatedPost?.status === 'pending_prompt_approval') {
          showToast('Content approved. Image prompt is ready for approval.', 'success');
        } else {
          showToast('Approval submitted. The next approval stage is still processing.', 'success');
        }
      } else if (action === 'reject') {
        await waitForPostStage(postId, currentPost => currentPost.status.includes('reject'), 8);
        showToast('Post rejected.', 'success');
      } else {
        await waitForPostStage(postId, currentPost => currentPost.status === 'pending_content_approval', 8);
        showToast('Post reset to pending.', 'success');
      }
    } catch (err) {
      showToast(`Failed to ${action} post.`, 'error');
      console.error(`Error during ${action}:`, err);
      await fetchPosts({ showLoading: false });
    } finally {
      window.setTimeout(() => clearPostActionState(postId), 1200);
    }
  };

  // Approve content, prompt, or image according to the post's current stage.
  const approvePost = (postId) => runPostAction(postId, 'approve');

  // Reject content, prompt, or image according to the post's current stage.
  const rejectPost = (postId) => runPostAction(postId, 'reject');

  // Reset a rejected post to content approval.
  const resetPost = (postId) => runPostAction(postId, 'reset');


  // Open image prompt editor
  const openEditModal = (post) => {
    setEditingPost(post);
    setEditedPrompt(post.imagePrompt || '');
    setEditedHashtags(post.hashtags || '');
    setShowEditModal(true);
  };

  // Open content editor
  const openContentEditModal = (post) => {
    setEditingPost(post);
    setEditedMessage(post.message || '');
    setShowContentEditModal(true);
  };

  // Save edited content and return the post to content review
  const saveContent = async () => {
    if (!editingPost) {
      showToast('No post selected', 'error');
      return;
    }

    try {
      const response = await fetch(`https://lighthouse.eduq-ai.com/webhook/dashboard/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'save_content',
          postId: editingPost.id,
          message: editedMessage.trim()
        })
      });

      if (!response.ok) throw new Error('Failed to save content');

      setShowContentEditModal(false);
      setEditingPost(null);
      showToast('Content saved. The post is ready for content review.', 'success');
      await fetchPosts({ showLoading: false });
    } catch (err) {
      showToast('Failed to save content', 'error');
      console.error('Error saving content:', err);
    }
  };

  const savePromptChanges = async () => {
    if (!editingPost) {
      throw new Error('No post selected');
    }

    const response = await fetch(`https://lighthouse.eduq-ai.com/webhook/dashboard/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'save',
        postId: editingPost.id,
        imagePrompt: editedPrompt.trim(),
        hashtags: editedHashtags.trim()
      })
    });

    if (!response.ok) throw new Error('Failed to save image prompt');
  };

  // Save the prompt without starting image generation.
  const saveEditedPrompt = async () => {
    if (!editingPost) {
      showToast('No post selected', 'error');
      return;
    }

    setSavingPrompt(true);
    try {
      await savePromptChanges();
      setShowEditModal(false);
      setEditingPost(null);
      showToast('Image prompt saved. Approve the prompt to generate a new image.', 'success');
      await fetchPosts({ showLoading: false });
    } catch (err) {
      showToast('Failed to save image prompt', 'error');
      console.error('Error saving image prompt:', err);
    } finally {
      setSavingPrompt(false);
    }
  };

  // Save the edited prompt and immediately send it through the prompt approval stage.
  const saveAndApprovePrompt = async () => {
    if (!editingPost) {
      showToast('No post selected', 'error');
      return;
    }

    setSavingPrompt(true);
    try {
      await savePromptChanges();
      const approvalUrl = `https://lighthouse.eduq-ai.com/webhook/facebook-prompt-approval?postId=${encodeURIComponent(editingPost.id)}&action=approve`;
      const response = await fetch(approvalUrl, { method: 'GET' });
      if (!response.ok) throw new Error('Prompt approval failed');

      setShowEditModal(false);
      setEditingPost(null);
      showToast('Prompt approved. Generating a new image...', 'success');
      const updatedPost = await waitForPostStage(editingPost.id, (post) => (
        post.status === 'pending_image_approval' || Boolean(post.imageUrl)
      ));

      if (updatedPost?.status === 'pending_image_approval' || updatedPost?.imageUrl) {
        showToast('New image generated. Review it before publishing.', 'success');
      } else {
        showToast('Image generation is still in progress. Refresh shortly.', 'success');
      }
      await fetchPosts({ showLoading: false });
    } catch (err) {
      showToast('Failed to approve prompt and generate image', 'error');
      console.error('Error approving edited prompt:', err);
      await fetchPosts({ showLoading: false });
    } finally {
      setSavingPrompt(false);
    }
  };

  // Toggle post selection
  const togglePostSelection = (postId) => {
    setSelectedPosts(prev => {
      const newSet = new Set(prev);
      if (newSet.has(postId)) {
        newSet.delete(postId);
      } else {
        newSet.add(postId);
      }
      return newSet;
    });
  };

  // Bulk approve
  const bulkApprove = async () => {
    if (selectedPosts.size === 0) return;
    
    const promises = Array.from(selectedPosts).map(id => approvePost(id));
    await Promise.all(promises);
    setSelectedPosts(new Set());
  };

  // Bulk reject
  const bulkReject = async () => {
    if (selectedPosts.size === 0) return;
    
    const promises = Array.from(selectedPosts).map(id => rejectPost(id));
    await Promise.all(promises);
    setSelectedPosts(new Set());
  };

  // Clear selection
  const clearSelection = () => {
    setSelectedPosts(new Set());
  };

  // Filter posts by search and filters
  const getFilteredPosts = () => {
    let filtered = [...posts];
    
    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(post => 
        (post.message && post.message.toLowerCase().includes(query)) ||
        (post.imagePrompt && post.imagePrompt.toLowerCase().includes(query))
      );
    }
    
    // Status filter
    if (statusFilter !== 'all') {
      if (statusFilter === 'rejected') {
        filtered = filtered.filter(p => p.status.includes('reject'));
      } else {
        filtered = filtered.filter(p => p.status === statusFilter);
      }
    }
    
    // Region filter
    if (regionFilter !== 'all') {
      filtered = filtered.filter(p => p.region === regionFilter);
    }
    
    // Date filter
    if (dateFilter !== 'all') {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      
      filtered = filtered.filter(post => {
        const postDate = new Date(post.createdAt || post.postDate);
        
        if (dateFilter === 'today') {
          return postDate >= today;
        } else if (dateFilter === 'week') {
          const weekAgo = new Date(today);
          weekAgo.setDate(weekAgo.getDate() - 7);
          return postDate >= weekAgo;
        } else if (dateFilter === 'month') {
          const monthAgo = new Date(today);
          monthAgo.setMonth(monthAgo.getMonth() - 1);
          return postDate >= monthAgo;
        }
        return true;
      });
    }
    
    return filtered;
  };

  // Get status class
  const getStatusClass = (status) => {
    if (status.includes('pending')) return 'pending';
    if (status.includes('reject')) return 'rejected';
    if (status === 'posted') return 'posted';
    return 'pending';
  };

  // Get status text
  const getStatusText = (status) => {
    const statusMap = {
      'pending_content_approval': 'Pending Content',
      'pending_prompt_approval': 'Pending Prompt',
      'pending_image_approval': 'Pending Image',
      'generating_image': 'Generating Image',
      'posted': 'Posted',
      'rejected': 'Rejected',
      'prompt_rejected': 'Prompt Rejected',
      'image_rejected': 'Image Rejected'
    };
    return statusMap[status] || status;
  };

  // Get approval stage and next action labels
  const getStageInfo = (status, hasImage) => {
    const stageMap = {
      pending_content_approval: {
        label: 'Stage 1: Content review',
        detail: 'Approve the content to start image generation.',
        tone: 'content'
      },
      pending_prompt_approval: {
        label: 'Stage 2: Prompt review',
        detail: 'Review the image prompt before generation.',
        tone: 'prompt'
      },
      generating_image: {
        label: 'Stage 2: Generating image',
        detail: 'Image generation is in progress. Please wait.',
        tone: 'processing'
      },
      pending_image_approval: {
        label: 'Stage 3: Image review',
        detail: hasImage ? 'Review the generated image before publishing.' : 'Waiting for the generated image.',
        tone: 'image'
      },
      posted: {
        label: 'Complete: Published',
        detail: 'This post has been published.',
        tone: 'complete'
      },
      rejected: {
        label: 'Closed: Rejected',
        detail: 'Reset the post to send it through approval again.',
        tone: 'rejected'
      },
      prompt_rejected: {
        label: 'Closed: Prompt rejected',
        detail: 'Edit the prompt or reset the post to try again.',
        tone: 'rejected'
      },
      image_rejected: {
        label: 'Closed: Image rejected',
        detail: 'Edit the prompt or reset the post to try again.',
        tone: 'rejected'
      }
    };
    return stageMap[status] || {
      label: 'Approval stage',
      detail: 'Review the post and choose an action.',
      tone: 'content'
    };
  };

  const getActionLabels = (status) => {
    if (status === 'pending_prompt_approval') {
      return { approve: 'Approve Prompt', reject: 'Reject Prompt' };
    }
    if (status === 'pending_image_approval') {
      return { approve: 'Approve Image', reject: 'Reject Image' };
    }
    return { approve: 'Approve Content', reject: 'Reject Content' };
  };

  // Get time ago string
  const getTimeAgo = (dateString) => {
    if (!dateString) return 'Unknown date';
    
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now - date;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);
    
    if (diffMins < 60) return `${diffMins} minutes ago`;
    if (diffHours < 24) return `${diffHours} hours ago`;
    if (diffDays < 7) return `${diffDays} days ago`;
    
    return date.toLocaleDateString();
  };

  // Check if post content can be edited
  const canEditContent = (post) => {
    return post.status === 'pending_content_approval';
  };

  // Check if a post can move back to content review
  const canBackToContent = (post) => {
    return [
      'pending_prompt_approval',
      'generating_image',
      'pending_image_approval'
    ].includes(post.status);
  };

  // Check if post can be edited
  const canEditPost = (post) => {
    return (
      post.status.includes('reject') || 
      post.status === 'pending_prompt_approval' ||
      post.status === 'pending_image_approval' ||
      (post.imagePrompt && post.imagePrompt.length > 0)
    );
  };

  // Check if post can be reset
  const canResetPost = (post) => {
    return post.status.includes('reject');
  };

  // Check if post can be approved/rejected
  const canApproveReject = (post) => {
    return [
      'pending_content_approval',
      'pending_prompt_approval',
      'pending_image_approval'
    ].includes(post.status);
  };

  const filteredPosts = getFilteredPosts();

  return (
    <div className="facebook-approvals">
      {/* Header */}
      <div className="facebook-approvals__header">
        <h1 className="facebook-approvals__title">Facebook Post Approval Dashboard</h1>
        <div className="facebook-approvals__header-actions">
          <button className="facebook-approvals__refresh-btn" onClick={fetchPosts}>
            Refresh
          </button>
          {onLogout && (
            <button className="facebook-approvals__logout-btn" onClick={onLogout}>
              Sign Out
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="facebook-approvals__main">
        {/* Stats */}
        <div className="facebook-approvals__stats">
          <div className="stat-card pending">
            <h3>Pending</h3>
            <div className="value">{stats.pending}</div>
          </div>
          <div className="stat-card approved">
            <h3>Approved</h3>
            <div className="value">{stats.approved}</div>
          </div>
          <div className="stat-card rejected">
            <h3>Rejected</h3>
            <div className="value">{stats.rejected}</div>
          </div>
          <div className="stat-card posted">
            <h3>Posted</h3>
            <div className="value">{stats.posted}</div>
          </div>
        </div>

        {/* Custom Post Generator */}
        <section className="custom-post-generator" aria-labelledby="custom-post-generator-title">
          <div className="custom-post-generator__header">
            <div>
              <h2 id="custom-post-generator-title">Create a Post from Your Brief</h2>
              <p>
                Paste raw news, notes, or an idea. EduQ AI will turn it into a trust-building Facebook post with a relevant product connection and call to action.
              </p>
            </div>
            <span className="custom-post-generator__badge">AI draft</span>
          </div>

          <form className="custom-post-generator__form" onSubmit={generateCustomPost}>
            <label className="custom-post-generator__label" htmlFor="custom-post-brief">
              What should the post be about?
            </label>
            <textarea
              id="custom-post-brief"
              className="custom-post-generator__textarea"
              value={customBrief}
              onChange={(event) => setCustomBrief(event.target.value)}
              placeholder="Paste raw news, research, a product idea, or rough notes here..."
              rows={8}
              maxLength={12000}
              disabled={generatingCustomPost}
            />
            <div className="custom-post-generator__hint">
              The AI will extract the useful facts, avoid unsupported claims, connect the topic to EduQ AI, and add hashtags.
            </div>

            <div className="custom-post-generator__options">
              <div>
                <label className="custom-post-generator__label" htmlFor="custom-post-audience">Audience</label>
                <select
                  id="custom-post-audience"
                  className="custom-post-generator__select"
                  value={customAudience}
                  onChange={(event) => setCustomAudience(event.target.value)}
                  disabled={generatingCustomPost}
                >
                  <option value="parents">Parents and students</option>
                  <option value="schools">Schools and educators</option>
                  <option value="general">General education audience</option>
                </select>
              </div>
              <div>
                <label className="custom-post-generator__label" htmlFor="custom-post-language">Language / format</label>
                <select
                  id="custom-post-language"
                  className="custom-post-generator__select"
                  value={customLanguage}
                  onChange={(event) => setCustomLanguage(event.target.value)}
                  disabled={generatingCustomPost}
                >
                  <option value="zh-HK">Hong Kong Traditional Chinese</option>
                  <option value="en">English</option>
                  <option value="bilingual">Traditional Chinese and English</option>
                </select>
              </div>
              <div>
                <label className="custom-post-generator__label" htmlFor="custom-post-date">Post date</label>
                <input
                  id="custom-post-date"
                  className="custom-post-generator__input"
                  type="date"
                  value={customPostDate}
                  onChange={(event) => setCustomPostDate(event.target.value)}
                  disabled={generatingCustomPost}
                />
              </div>
            </div>

            <div className="custom-post-generator__footer">
              <span className="custom-post-generator__counter">{customBrief.length.toLocaleString()} / 12,000</span>
              <button
                type="submit"
                className="custom-post-generator__submit"
                disabled={generatingCustomPost || !customBrief.trim()}
              >
                {generatingCustomPost ? 'Generating draft...' : 'Generate Facebook Post'}
              </button>
            </div>
          </form>
        </section>

        {/* Search and Filters */}
        <div className="facebook-approvals__filters">
          <input
            type="text"
            className="search-input"
            placeholder="Search posts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          
          <select 
            className="filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {statusOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          
          <select 
            className="filter-select"
            value={regionFilter}
            onChange={(e) => setRegionFilter(e.target.value)}
          >
            {regionOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
          
          <select 
            className="filter-select"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          >
            {dateOptions.map(opt => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        {/* Loading */}
        {loading && (
          <div className="facebook-approvals__loading">
            <div className="loading-spinner"></div>
            <p>Loading posts...</p>
          </div>
        )}

        {/* Error */}
        {error && (
          <div className="facebook-approvals__error">
            Error: {error}
          </div>
        )}

        {/* Posts Grid */}
        {!loading && !error && (
          <div className="posts-grid">
            {filteredPosts.length === 0 ? (
              <div className="posts-grid__empty">
                <h3>No posts found</h3>
                <p>Try adjusting your filters or search query.</p>
              </div>
            ) : (
              filteredPosts.map(post => {
                const statusClass = getStatusClass(post.status);
                const statusText = getStatusText(post.status);
                const hasImage = post.imageUrl && post.imageUrl.length > 0;
                const region = post.region || 'HK';
                const timeAgo = getTimeAgo(post.createdAt || post.postDate);
                const actionState = actionStates[post.id];
                const stageInfo = getStageInfo(post.status, hasImage);
                const actionLabels = getActionLabels(post.status);

                return (
                  <PostCard
                    key={post.id}
                    post={post}
                    statusClass={statusClass}
                    statusText={statusText}
                    stageInfo={stageInfo}
                    actionState={actionState}
                    approveLabel={actionLabels.approve}
                    rejectLabel={actionLabels.reject}
                    hasImage={hasImage}
                    region={region}
                    timeAgo={timeAgo}
                    isSelected={selectedPosts.has(post.id)}
                    onToggleSelect={() => togglePostSelection(post.id)}
                    onApprove={() => approvePost(post.id)}
                    onReject={() => rejectPost(post.id)}
                    onEdit={() => openEditModal(post)}
                    onEditContent={() => openContentEditModal(post)}
                    onBackToContent={() => resetPost(post.id)}
                    onReset={() => resetPost(post.id)}
                    canApproveReject={canApproveReject(post) && !actionState}
                    canEdit={canEditPost(post) && !actionState}
                    canEditContent={canEditContent(post) && !actionState}
                    canBackToContent={canBackToContent(post) && !actionState}
                    canReset={canResetPost(post) && !actionState}
                  />
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Bulk Actions Bar */}
      {selectedPosts.size > 0 && (
        <div className="bulk-actions-bar">
          <span className="bulk-actions-bar__count">
            {selectedPosts.size} post{selectedPosts.size !== 1 ? 's' : ''} selected
          </span>
          <div className="bulk-actions-bar__actions">
            <button className="bulk-btn approve" onClick={bulkApprove}>
              Approve All
            </button>
            <button className="bulk-btn reject" onClick={bulkReject}>
              Reject All
            </button>
            <button className="bulk-btn clear" onClick={clearSelection}>
              Clear Selection
            </button>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {showEditModal && editingPost && (
        <div className="edit-modal" onClick={() => setShowEditModal(false)}>
          <div className="edit-modal__content" onClick={e => e.stopPropagation()}>
            <div className="edit-modal__header">
              <h2>Edit Image Prompt</h2>
              <button className="edit-modal__close" onClick={() => setShowEditModal(false)}>
                ×
              </button>
            </div>
            
            <div className="edit-modal__body">
              <div style={{ marginBottom: '12px', fontSize: '14px', color: '#718096' }}>
                <strong>Post #{editingPost.id}</strong> - {getStatusText(editingPost.status)}
              </div>

              {editingPost.status === 'pending_prompt_approval' && (
                <div className="prompt-approval-note">
                  Save the prompt only to keep it in review, or use <strong>Save &amp; Generate New Image</strong> to approve this prompt and start image generation immediately.
                </div>
              )}
              
              {/* Content Preview */}
              {editingPost.message && (
                <div style={{ marginBottom: '16px' }}>
                  <label style={{ display: 'block', fontWeight: '600', marginBottom: '8px' }}>
                    Content Preview:
                  </label>
                  <div style={{ 
                    padding: '12px', 
                    background: '#f9fafb', 
                    borderRadius: '8px',
                    fontSize: '14px',
                    lineHeight: '1.6',
                    maxHeight: '150px',
                    overflow: 'auto'
                  }}>
                    {editingPost.message}
                  </div>
                </div>
              )}
              
              {/* Hashtags Edit */}
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontWeight: '600', marginBottom: '8px' }}>
                  Hashtags:
                </label>
                <input
                  type="text"
                  value={editedHashtags}
                  onChange={(e) => setEditedHashtags(e.target.value)}
                  placeholder="#EduQAI #香港教育 #小學學習"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    border: '1px solid #d1d5db',
                    borderRadius: '8px',
                    fontSize: '14px'
                  }}
                />
                <div style={{ fontSize: '12px', color: '#6b7280', marginTop: '4px' }}>
                  Space-separated hashtags (e.g., #EduQAI #數學學習)
                </div>
              </div>
              
              {/* Image Prompt Edit */}
              <div>
                <label style={{ display: 'block', fontWeight: '600', marginBottom: '8px' }}>
                  Image Prompt:
                </label>
                <textarea
                  value={editedPrompt}
                  onChange={(e) => setEditedPrompt(e.target.value)}
                  placeholder="Enter image prompt..."
                  rows={6}
                />
                <div className="edit-modal__char-count">
                  {editedPrompt.length} characters
                </div>
              </div>
            </div>
            
            <div className="edit-modal__footer">
              <button className="action-btn reject" onClick={() => setShowEditModal(false)} disabled={savingPrompt}>
                Cancel
              </button>
              <button className="action-btn edit" onClick={saveEditedPrompt} disabled={savingPrompt}>
                {savingPrompt ? 'Saving...' : 'Save Prompt'}
              </button>
              {editingPost.status === 'pending_prompt_approval' && (
                <button className="action-btn approve" onClick={saveAndApprovePrompt} disabled={savingPrompt}>
                  {savingPrompt ? 'Generating...' : 'Save & Generate New Image'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {showContentEditModal && editingPost && (
        <div className="edit-modal" onClick={() => setShowContentEditModal(false)}>
          <div className="edit-modal__content" onClick={e => e.stopPropagation()}>
            <div className="edit-modal__header">
              <h2>Edit Post Content</h2>
              <button className="edit-modal__close" onClick={() => setShowContentEditModal(false)}>
                ×
              </button>
            </div>
            <div className="edit-modal__body">
              <div className="content-edit-stage-note">
                Editing content clears any downstream prompt or image so the post can restart at content review.
              </div>
              <label className="content-edit-label" htmlFor="content-edit-message">
                Post Content
              </label>
              <textarea
                id="content-edit-message"
                className="content-edit-textarea"
                value={editedMessage}
                onChange={(event) => setEditedMessage(event.target.value)}
                rows={14}
                placeholder="Enter the Facebook post content..."
              />
              <div className="edit-modal__char-count">
                {editedMessage.length} characters
              </div>
            </div>
            <div className="edit-modal__footer">
              <button className="action-btn reject" onClick={() => setShowContentEditModal(false)}>
                Cancel
              </button>
              <button className="action-btn approve" onClick={saveContent}>
                Save Content
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast Container */}
      <div className="toast-container">
        {toasts.map(toast => (
          <div key={toast.id} className={`toast ${toast.type}`}>
            {toast.message}
          </div>
        ))}
      </div>
    </div>
  );
};

// Post Card Component with Show More functionality
const PostCard = ({ 
  post, 
  statusClass, 
  statusText,
  stageInfo,
  actionState,
  approveLabel,
  rejectLabel,
  hasImage, 
  region, 
  timeAgo,
  isSelected,
  onToggleSelect,
  onApprove,
  onReject,
  onEdit,
  onEditContent,
  onBackToContent,
  onReset,
  canApproveReject,
  canEdit,
  canEditContent,
  canBackToContent,
  canReset
}) => {
  const [showFullContent, setShowFullContent] = useState(false);
  const [showFullPrompt, setShowFullPrompt] = useState(false);
  
  const maxContentLength = 300;
  const maxPromptLength = 200;
  
  const truncatedContent = post.message && post.message.length > maxContentLength
    ? post.message.substring(0, maxContentLength) + '...'
    : post.message;
    
  const truncatedPrompt = post.imagePrompt && post.imagePrompt.length > maxPromptLength
    ? post.imagePrompt.substring(0, maxPromptLength) + '...'
    : post.imagePrompt;

  return (
    <div className="post-card">
      <input
        type="checkbox"
        className="post-checkbox"
        checked={isSelected}
        onChange={onToggleSelect}
      />
      
      <div className="post-header">
        <span className="post-id">#{post.id}</span>
        <span className={`status-badge ${statusClass}`}>{statusText}</span>
      </div>

      <div className="post-time">{timeAgo}</div>

      {stageInfo && (
        <div className={`approval-stage approval-stage--${stageInfo.tone}`}>
          <div className="approval-stage__label">{stageInfo.label}</div>
          <div className="approval-stage__detail">{stageInfo.detail}</div>
        </div>
      )}

      {actionState && (
        <div className="post-action-progress" role="status" aria-live="polite">
          <span className="post-action-progress__spinner" aria-hidden="true"></span>
          <span>{actionState.message}</span>
        </div>
      )}

      {post.message && (
        <div className="post-content">
          {showFullContent ? post.message : truncatedContent}
          {post.message && post.message.length > maxContentLength && (
            <button 
              className="show-more-btn"
              onClick={() => setShowFullContent(!showFullContent)}
            >
              {showFullContent ? 'Show less' : 'Show more'}
            </button>
          )}
        </div>
      )}

      {post.hashtags && (
        <div className="post-hashtags">
          <strong>Tags:</strong>
          <div className="hashtags-text">{post.hashtags}</div>
        </div>
      )}

      {post.imagePrompt && (
        <div className="post-prompt">
          <strong>Image Prompt:</strong>
          <div className="prompt-text">
            {showFullPrompt ? post.imagePrompt : truncatedPrompt}
            {post.imagePrompt && post.imagePrompt.length > maxPromptLength && (
              <button 
                className="show-more-btn"
                onClick={() => setShowFullPrompt(!showFullPrompt)}
              >
                {showFullPrompt ? 'Show less' : 'Show more'}
              </button>
            )}
          </div>
        </div>
      )}

      {hasImage && (
        <div className="post-image">
          <img src={post.imageUrl} alt="Post" loading="lazy" />
        </div>
      )}

      <div className="post-footer">
        <div className="post-meta">
          <span className="meta-badge">{region}</span>
          {hasImage && <span className="meta-badge">Image</span>}
        </div>

        <div className="post-actions">
          {canApproveReject && (
            <>
              <button className="action-btn approve" onClick={onApprove} disabled={Boolean(actionState)}>
                {actionState?.action === 'approve' ? 'Working...' : approveLabel}
              </button>
              <button className="action-btn reject" onClick={onReject} disabled={Boolean(actionState)}>
                {actionState?.action === 'reject' ? 'Working...' : rejectLabel}
              </button>
            </>
          )}

          {canEditContent && (
            <button className="action-btn content-edit" onClick={onEditContent}>
              Edit Content
            </button>
          )}

          {canBackToContent && (
            <button className="action-btn back-content" onClick={onBackToContent}>
              Back to Content
            </button>
          )}

          {canEdit && (
            <button className="action-btn edit" onClick={onEdit}>
              Edit Prompt
            </button>
          )}

          {canReset && (
            <button className="action-btn reset" onClick={onReset} title="Reset post to pending">
              Reset
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default FacebookApprovals;
