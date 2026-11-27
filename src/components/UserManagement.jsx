import { useState, useEffect } from 'react';
import axios from 'axios';
import API_BASE_URL from '../config/api';
import { format } from 'date-fns';
import SectionToggle from './SectionToggle';
import FormStatus from './FormStatus';

export default function UserManagement() {
  const [users, setUsers] = useState([]);
  const [pendingUsers, setPendingUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [activeTab, setActiveTab] = useState('pending'); // 'pending' or 'all'
  const [passwordResetUser, setPasswordResetUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [saveNotice, setSaveNotice] = useState('');

  useEffect(() => {
    fetchCurrentUser();
    fetchUsers();
    fetchPendingUsers();
  }, []);

  const fetchCurrentUser = () => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const base64Url = token.split('.')[1];
        const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
        const payload = JSON.parse(window.atob(base64));
        setCurrentUser(payload);
      } catch (err) {
        console.error('Error decoding token:', err);
      }
    }
  };

  const fetchUsers = async () => {
    try {
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/api/admin/users`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setUsers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching users:', err);
      if (err.response?.status === 403) {
        setError('You do not have permission to view users.');
      } else {
        setError('Failed to load users');
      }
    }
  };

  const fetchPendingUsers = async () => {
    try {
      setLoading(true);
      const token = localStorage.getItem('token');
      const res = await axios.get(`${API_BASE_URL}/api/admin/users/pending`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setPendingUsers(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      console.error('Error fetching pending users:', err);
      if (err.response?.status === 403) {
        setError('You do not have permission to manage users.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (userId, username, role) => {
    const label = role === 'staff' ? 'staff' : 'an admin';
    if (!confirm(`Approve ${username} as ${label}?`)) return;

    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API_BASE_URL}/api/admin/users/${userId}/approve`,
        { role },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      
      setSaveNotice(`${username} approved`);
      fetchUsers();
      fetchPendingUsers();
    } catch (err) {
      alert(`❌ Failed to approve user: ${err.response?.data?.msg || err.message}`);
    }
  };

  const handleReject = async (userId, username) => {
    if (!confirm(`Reject ${username}'s admin request?`)) return;

    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API_BASE_URL}/api/admin/users/${userId}/reject`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      
      alert(`❌ ${username} has been rejected`);
      fetchUsers();
      fetchPendingUsers();
    } catch (err) {
      alert(`❌ Failed to reject user: ${err.response?.data?.msg || err.message}`);
    }
  };

  const handlePromote = async (userId, username) => {
    if (!confirm(`Promote ${username} to Super Admin? This gives them full system access.`)) return;

    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API_BASE_URL}/api/admin/users/${userId}/promote`,
        {},
        { headers: { Authorization: `Bearer ${token}` } }
      );
      
      setSaveNotice(`${username} promoted`);
      fetchUsers();
    } catch (err) {
      alert(`❌ Failed to promote user: ${err.response?.data?.msg || err.message}`);
    }
  };

  const handleDelete = async (userId, username) => {
    if (!confirm(`Delete user ${username}? This action cannot be undone.`)) return;

    try {
      const token = localStorage.getItem('token');
      await axios.delete(
        `${API_BASE_URL}/api/admin/users/${userId}`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      
      alert(`🗑️ ${username} has been deleted`);
      fetchUsers();
      fetchPendingUsers();
    } catch (err) {
      alert(`❌ Failed to delete user: ${err.response?.data?.msg || err.message}`);
    }
  };

  const openPasswordReset = (user) => {
    setPasswordResetUser(user);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
  };

  const closePasswordReset = () => {
    setPasswordResetUser(null);
    setNewPassword('');
    setConfirmPassword('');
    setPasswordError('');
  };

  const handlePasswordReset = async (e) => {
    e.preventDefault();
    setPasswordError('');

    if (newPassword.length < 6) {
      setPasswordError('Password must be at least 6 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('Passwords do not match');
      return;
    }

    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API_BASE_URL}/api/admin/users/${passwordResetUser._id}/password`,
        { newPassword },
        { headers: { Authorization: `Bearer ${token}` } }
      );

      setSaveNotice(`Password saved for ${passwordResetUser.username}`);
      closePasswordReset();
    } catch (err) {
      setPasswordError(err.response?.data?.msg || err.message || 'Failed to reset password');
    }
  };

  const savePayRate = async (event, userId) => {
    event.preventDefault();
    const laborRate = Number(new FormData(event.target).get('laborRate'));
    try {
      const token = localStorage.getItem('token');
      await axios.put(
        `${API_BASE_URL}/api/admin/users/${userId}/labor-rate`,
        { laborRate },
        { headers: { Authorization: `Bearer ${token}` } }
      );
      setSaveNotice('Pay rate saved');
      fetchUsers();
    } catch (err) {
      alert(err.response?.data?.msg || 'Failed to save pay rate');
    }
  };

  const getRoleBadge = (role) => {
    const badges = {
      'super-admin': 'bg-purple-600 text-white',
      'admin': 'bg-blue-600 text-white',
      'pending': 'bg-gray-400 text-white'
    };
    return badges[role] || 'bg-gray-400 text-white';
  };

  const getStatusBadge = (status) => {
    const badges = {
      'approved': 'bg-green-600 text-white',
      'pending': 'bg-yellow-600 text-white',
      'rejected': 'bg-red-600 text-white'
    };
    return badges[status] || 'bg-gray-400 text-white';
  };

  if (loading) {
    return (
      <div className="p-8 text-black max-w-6xl mx-auto">
        <h1 className="text-2xl mb-4 text-black">User Management</h1>
        <p className="text-black">Loading users...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8 text-black max-w-6xl mx-auto">
        <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded mb-4">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 text-black max-w-6xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-black mt-4">User Management</h1>
        <p className="text-gray-600 mt-2 text-sm md:text-base">Manage admin users and approve pending requests</p>
        <FormStatus message={saveNotice} tone="success" />
      </div>

      {/* Tabs */}
      <div className="flex gap-4 border-b border-gray-300 mb-6">
        <button
          onClick={() => setActiveTab('pending')}
          className={`pb-2 px-4 ${activeTab === 'pending' ? 'border-b-2 border-blue-600 text-blue-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
        >
          Pending Requests ({pendingUsers.length})
        </button>
        <button
          onClick={() => setActiveTab('all')}
          className={`pb-2 px-4 ${activeTab === 'all' ? 'border-b-2 border-blue-600 text-blue-600 font-semibold' : 'text-gray-600 hover:text-gray-900'}`}
        >
          All Users ({users.length})
        </button>
      </div>

      {/* Pending Users Tab */}
      {activeTab === 'pending' && (
        <SectionToggle title="Pending Admin Requests">
          {pendingUsers.length === 0 ? (
            <div className="bg-white border border-gray-300 rounded-lg p-8 text-center">
              <p className="text-gray-600">No pending admin requests.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {pendingUsers.map(user => (
                <div key={user._id} className="bg-white border border-gray-300 rounded-lg p-6 shadow-sm">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="text-xl font-bold text-black">{user.username}</h3>
                      <p className="text-gray-600">{user.email}</p>
                      <p className="text-sm text-gray-500 mt-2">
                        Requested: {format(new Date(user.createdAt), 'PPpp')}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleApprove(user._id, user.username, 'staff')}
                        className="bg-green-500 text-white px-4 py-2 rounded hover:bg-green-600"
                      >
                        Approve as staff
                      </button>
                      <button
                        onClick={() => handleApprove(user._id, user.username, 'admin')}
                        className="bg-blue-500 text-white px-4 py-2 rounded hover:bg-blue-600"
                      >
                        Approve as admin
                      </button>
                      <button
                        onClick={() => handleReject(user._id, user.username)}
                        className="bg-red-500 text-white px-4 py-2 rounded hover:bg-red-600"
                      >
                        ✗ Reject
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SectionToggle>
      )}

      {/* All Users Tab */}
      {activeTab === 'all' && (
        <SectionToggle title="All Users">
          <div className="bg-white border border-gray-300 rounded-lg shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse min-w-[700px]">
              <thead>
                <tr className="border-b border-gray-200 bg-gray-50">
                  <th className="text-left p-4 text-black font-semibold">Username</th>
                  <th className="text-left p-4 text-black font-semibold">Email</th>
                  <th className="text-left p-4 text-black font-semibold">Role</th>
                  <th className="text-left p-4 text-black font-semibold">Status</th>
                  <th className="text-left p-4 text-black font-semibold">Created</th>
                  <th className="text-left p-4 text-black font-semibold">Pay rate</th>
                  <th className="text-left p-4 text-black font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {users.map(user => (
                  <tr key={user._id} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="p-4 font-semibold text-black">{user.username}</td>
                    <td className="p-4 text-black">{user.email}</td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${getRoleBadge(user.role)}`}>
                        {user.role}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded text-xs font-medium ${getStatusBadge(user.status)}`}>
                        {user.status}
                      </span>
                    </td>
                    <td className="p-4 text-sm text-gray-600">
                      {format(new Date(user.createdAt), 'PP')}
                    </td>
                    <td className="p-4">
                      {user.role === 'customer' ? (
                        <span className="text-sm text-gray-500">—</span>
                      ) : (
                        <form onSubmit={(event) => savePayRate(event, user._id)} className="flex gap-2 items-center">
                          <input
                            name="laborRate"
                            type="number"
                            min="0"
                            step="0.01"
                            aria-label={`Pay rate for ${user.username}`}
                            defaultValue={user.laborRate || 0}
                            className="w-24 border border-gray-300 rounded px-2 py-1 text-black"
                          />
                          <button type="submit" className="text-sm text-blue-700">Save</button>
                        </form>
                      )}
                    </td>
                    <td className="p-4">
                      <div className="flex gap-2 flex-wrap">
                        <button
                          onClick={() => openPasswordReset(user)}
                          className="text-blue-600 hover:text-blue-800 text-sm font-medium"
                          title="Reset Password"
                        >
                          🔑 Reset Password
                        </button>
                        {user.role !== 'super-admin' && user.role !== 'customer' && user.status === 'approved' && (
                          <button
                            onClick={() => handlePromote(user._id, user.username)}
                            className="text-purple-600 hover:text-purple-800 text-sm font-medium"
                            title="Promote to Super Admin"
                          >
                            ⬆️ Promote
                          </button>
                        )}
                        {user._id !== currentUser?.id && (
                          <button
                            onClick={() => handleDelete(user._id, user.username)}
                            className="text-red-600 hover:text-red-800 text-sm font-medium"
                            title="Delete User"
                          >
                            🗑️ Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        </SectionToggle>
      )}

      {passwordResetUser && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg shadow-lg p-6 w-full max-w-md">
            <h3 className="text-xl font-bold text-black mb-2">Reset Password</h3>
            <p className="text-gray-600 mb-4">
              Set a new password for <strong>{passwordResetUser.username}</strong>
            </p>
            <form onSubmit={handlePasswordReset} className="space-y-4">
              <div>
                <label htmlFor="new-password" className="block text-sm font-medium text-black mb-1">
                  New Password
                </label>
                <input
                  id="new-password"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-black"
                  minLength={6}
                  required
                />
              </div>
              <div>
                <label htmlFor="confirm-password" className="block text-sm font-medium text-black mb-1">
                  Confirm Password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full border border-gray-300 rounded px-3 py-2 text-black"
                  minLength={6}
                  required
                />
              </div>
              {passwordError && (
                <p className="text-red-600 text-sm">{passwordError}</p>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={closePasswordReset}
                  className="px-4 py-2 rounded border border-gray-300 text-gray-700 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-blue-500 text-white hover:bg-blue-600"
                >
                  Reset Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

